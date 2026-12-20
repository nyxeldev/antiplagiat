"""Kafedra/fan nomi avtomatik tarjimasi -- DeepL API orqali, FAQAT shu modul
orqali tashqi tarmoqqa chiqadi (backend hali boshqa hech qanday HTTP client
ishlatmaydi). admin_api.py'ning POST /admin/translate'i buni admin aniq
"Avtomatik tarjima" tugmasini bosganda chaqiradi -- hech qachon kafedra/fan
saqlash yo'lining o'zida emas, shu bilan DeepL uzilishi CRUD'ni bloklamaydi.
"""
import os

import httpx

from backend.persistence import ServiceError

TARGET_LOCALES = ("ru", "en", "ar")
TIMEOUT_SECONDS = 10


def translate_name(text, api_key=None):
    """O'zbekcha `text`ni ru/en/ar'ga tarjima qiladi: {"ru": ..., "en": ...,
    "ar": ...}. Kalit yo'q/tarmoq xatosi/DeepL xatosi -- barchasi
    ServiceError("translation_unavailable", ..., 503) sifatida ko'tariladi,
    "bu so'zni DeepL bilmaydi" uchun emas, faqat xizmat ISHLAMAGANDA.
    """
    api_key = api_key or os.environ.get("ANTIPLAGIAT_DEEPL_API_KEY", "")
    if not api_key:
        raise ServiceError("translation_unavailable", "Tarjima xizmati sozlanmagan (DeepL kaliti yo'q).", 503)
    # DeepL free-tier keys are documented to end in ":fx"; anything else is
    # assumed Pro. A misclassified key simply fails below with DeepL's own
    # auth error, same path as any other failure.
    base_url = "https://api-free.deepl.com" if api_key.endswith(":fx") else "https://api.deepl.com"
    result = {}
    try:
        with httpx.Client(timeout=TIMEOUT_SECONDS) as client:
            for target in TARGET_LOCALES:
                response = client.post(
                    f"{base_url}/v2/translate",
                    headers={"Authorization": f"DeepL-Auth-Key {api_key}"},
                    data={"text": text, "source_lang": "UZ", "target_lang": target.upper()})
                response.raise_for_status()
                translations = response.json().get("translations") or []
                if not translations:
                    raise ServiceError("translation_unavailable", "DeepL bo'sh javob qaytardi.", 503)
                result[target] = translations[0]["text"]
    except httpx.HTTPError as error:
        raise ServiceError("translation_unavailable", "Tarjima xizmati vaqtincha ishlamayapti.", 503) from error
    return result
