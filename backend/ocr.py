"""Skan sahifalar uchun bulutli OCR (OCR.space) -- FAQAT shu modul orqali
OCR.space API'ga chiqadi. backend/comparison/worker.py (sandboxed subprocess)
hech qachon API kalitini olmaydi (runner.py'ning environment tozalashi),
shuning uchun bu chaqiruv har doim asosiy processda, foydalanuvchi OCR
checkbox'ini aniq belgilaganda ishlaydi -- hech qachon avtomatik emas,
backend/translation.py'dagi DeepL chaqiruvi bilan bir xil naqsh.

OCR.space tanlangan (Google Cloud Vision o'rniga), chunki bepul kalit
hech qanday billing/karta talab qilmaydi -- faqat email bilan ro'yxatdan
o'tish (https://ocr.space/ocrapi/freekey).
"""
import base64
import os

import httpx

from backend.persistence import ServiceError

TIMEOUT_SECONDS = 20
OCR_SPACE_URL = "https://api.ocr.space/parse/image"


def ocr_page_image(image_bytes, api_key=None):
    """Bitta sahifa rasmidan matn ajratadi. Kalit yo'q/tarmoq xatosi/OCR.space
    xatosi -- barchasi ServiceError("ocr_unavailable", ..., 503) sifatida
    ko'tariladi, translate_name()'ning xatti-harakati bilan bir xil."""
    api_key = api_key or os.environ.get("ANTIPLAGIAT_OCRSPACE_API_KEY", "")
    if not api_key:
        raise ServiceError("ocr_unavailable", "OCR xizmati sozlanmagan (OCR.space kaliti yo'q).", 503)
    data_uri = "data:image/png;base64," + base64.b64encode(image_bytes).decode("ascii")
    try:
        with httpx.Client(timeout=TIMEOUT_SECONDS) as client:
            response = client.post(
                OCR_SPACE_URL,
                headers={"apikey": api_key},
                data={
                    "base64Image": data_uri,
                    "language": "auto",
                    "OCREngine": "2",
                    "scale": "true",
                    "isOverlayRequired": "false",
                },
            )
            response.raise_for_status()
            data = response.json()
    except httpx.HTTPError as error:
        raise ServiceError("ocr_unavailable", "OCR xizmati vaqtincha ishlamayapti.", 503) from error
    if data.get("IsErroredOnProcessing"):
        raise ServiceError("ocr_unavailable", "OCR xizmati xato qaytardi.", 503)
    results = data.get("ParsedResults") or []
    return results[0].get("ParsedText", "") if results else ""


async def ocr_pages(pending_pages, concurrency, api_key=None):
    """pending_pages: [{"page": int, "image_b64": str}, ...] -> {page: text}.
    OCR.space chaqiruvlari parallel (concurrency bilan chegaralangan)
    ishlaydi, chunki bular backend/comparison/api.py'ning global
    bitta-vaqtda-bitta-ishlov lock'i ushlab turilgan paytda bajariladi."""
    import asyncio

    semaphore = asyncio.Semaphore(concurrency)

    async def resolve(item):
        async with semaphore:
            text = await asyncio.to_thread(ocr_page_image, base64.b64decode(item["image_b64"]), api_key)
            return item["page"], text

    results = await asyncio.gather(*(resolve(item) for item in pending_pages))
    return dict(results)
