"""Skan sahifalar uchun bulutli OCR (Google Cloud Vision) -- FAQAT shu modul
orqali Vision API'ga chiqadi. backend/comparison/worker.py (sandboxed
subprocess) hech qachon API kalitini olmaydi (runner.py'ning environment
tozalashi), shuning uchun bu chaqiruv har doim asosiy processda, foydalanuvchi
OCR checkbox'ini aniq belgilaganda ishlaydi -- hech qachon avtomatik emas,
backend/translation.py'dagi DeepL chaqiruvi bilan bir xil naqsh.
"""
import base64
import os

import httpx

from backend.persistence import ServiceError

TIMEOUT_SECONDS = 20
VISION_URL = "https://vision.googleapis.com/v1/images:annotate"


def ocr_page_image(image_bytes, api_key=None):
    """Bitta sahifa rasmidan matn ajratadi. Kalit yo'q/tarmoq xatosi/Vision
    xatosi -- barchasi ServiceError("ocr_unavailable", ..., 503) sifatida
    ko'tariladi, translate_name()'ning xatti-harakati bilan bir xil."""
    api_key = api_key or os.environ.get("ANTIPLAGIAT_GOOGLE_VISION_API_KEY", "")
    if not api_key:
        raise ServiceError("ocr_unavailable", "OCR xizmati sozlanmagan (Vision kaliti yo'q).", 503)
    payload = {"requests": [{
        "image": {"content": base64.b64encode(image_bytes).decode("ascii")},
        "features": [{"type": "TEXT_DETECTION"}],
    }]}
    try:
        with httpx.Client(timeout=TIMEOUT_SECONDS) as client:
            response = client.post(VISION_URL, params={"key": api_key}, json=payload)
            response.raise_for_status()
            data = response.json()
    except httpx.HTTPError as error:
        raise ServiceError("ocr_unavailable", "OCR xizmati vaqtincha ishlamayapti.", 503) from error
    result = (data.get("responses") or [{}])[0]
    if "error" in result:
        raise ServiceError("ocr_unavailable", "OCR xizmati xato qaytardi.", 503)
    annotation = result.get("fullTextAnnotation")
    return annotation["text"] if annotation else ""


async def ocr_pages(pending_pages, concurrency, api_key=None):
    """pending_pages: [{"page": int, "image_b64": str}, ...] -> {page: text}.
    Vision API chaqiruvlari parallel (concurrency bilan chegaralangan)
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
