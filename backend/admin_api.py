"""Admin panel -- roles-phase1 3-bosqich (docs/decisions.md Sect.20): account,
role and kafedra management for admin/super_admin via the web UI, not just
the manage.py CLI. Every endpoint here is require_admin-gated.
"""
import asyncio
import json

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from backend import auth, departments, manage, rate_limit, subjects, translation
from backend.manage import UsernameTakenError
from backend.persistence import ServiceError

router = APIRouter()
HEADERS = {"Cache-Control": "no-store"}
MAX_BODY_BYTES = 4096


def _nomi_object(row):
    """{"uz","ru","en","ar"} from a kafedra/fan row -- the backend stays
    locale-agnostic (docs/decisions.md's existing pattern: locale is a
    frontend/next-intl concern), so every reader gets all 4 variants and
    picks its own display value."""
    return {"uz": row["nomi"], "ru": row["nomi_ru"], "en": row["nomi_en"], "ar": row["nomi_ar"]}


async def _read_json_body(request):
    body = bytearray()
    try:
        async with asyncio.timeout(10):
            async for chunk in request.stream():
                if len(body) + len(chunk) > MAX_BODY_BYTES:
                    raise ServiceError("validation_error", "So‘rov tanasi juda uzun.", 400)
                body.extend(chunk)
    except TimeoutError:
        raise ServiceError("upload_interrupted", "So‘rov vaqti tugadi.", 408) from None
    try:
        return json.loads(body)
    except (ValueError, AttributeError, UnicodeError):
        raise ServiceError("validation_error", "So‘rov tanasi noto‘g‘ri JSON.", 400) from None


@router.get("/admin/users")
def search_users(request: Request, q: str = "", role: str | None = None, kafedra_id: str | None = None,
                 enabled: bool | None = None, page: int = 1):
    admin = auth.require_admin(request)
    rate_limit.enforce(admin["id"], "admin")
    return JSONResponse(manage.search_users(None, q, role=role, kafedra_id=kafedra_id, enabled=enabled, page=page),
                        headers=HEADERS)


@router.post("/admin/users")
async def create_account(request: Request):
    admin = await run_in_threadpool(auth.require_admin, request)
    rate_limit.enforce(admin["id"], "admin")
    body = await _read_json_body(request)
    username, password, role = body.get("username"), body.get("password"), body.get("role")
    if role == "super_admin":
        raise ServiceError("validation_error", "super_admin faqat CLI orqali beriladi.", 400)
    # super_admin oversight pass: an admin tier account (role="admin") can only
    # be created by a super_admin -- otherwise any admin could mint a sibling.
    if role == "admin" and admin["role"] != "super_admin":
        raise ServiceError("forbidden", "Admin akkauntini faqat super_admin yarata oladi.", 403)
    if not isinstance(username, str) or not isinstance(password, str) or not isinstance(role, str):
        raise ServiceError("validation_error", "username/password/role majburiy.", 400)
    try:
        user_id = manage.create_user(None, username, password, role)
    except UsernameTakenError as error:
        raise ServiceError("username_taken", str(error), 409) from None
    except ValueError as error:
        raise ServiceError("validation_error", str(error), 400) from None
    await run_in_threadpool(auth.record_audit, admin["id"], "create_account", user_id, {"role": role})
    return JSONResponse({"id": str(user_id), "username": username, "role": role}, headers=HEADERS, status_code=201)


@router.post("/admin/users/{user_id}/role")
async def set_role(request: Request, user_id: str):
    admin = await run_in_threadpool(auth.require_admin, request)
    rate_limit.enforce(admin["id"], "admin")
    body = await _read_json_body(request)
    return JSONResponse(auth.set_role(user_id, body.get("role"), admin["id"], admin["role"]), headers=HEADERS)


@router.post("/admin/users/{user_id}/kafedra")
async def set_kafedra(request: Request, user_id: str):
    admin = await run_in_threadpool(auth.require_admin, request)
    rate_limit.enforce(admin["id"], "admin")
    body = await _read_json_body(request)
    return JSONResponse(auth.set_kafedra(user_id, body.get("qisqa_kodi"), admin["id"]), headers=HEADERS)


@router.post("/admin/users/{user_id}/enabled")
async def set_enabled(request: Request, user_id: str):
    admin = await run_in_threadpool(auth.require_admin, request)
    rate_limit.enforce(admin["id"], "admin")
    body = await _read_json_body(request)
    return JSONResponse(auth.set_enabled(user_id, body.get("enabled"), admin["id"]), headers=HEADERS)


@router.post("/admin/users/{user_id}/password")
async def reset_password(request: Request, user_id: str):
    """Admin/super_admin resets another account's forgotten password --
    see auth.admin_reset_password()'s docstring for why this exists.
    """
    admin = await run_in_threadpool(auth.require_admin, request)
    rate_limit.enforce(admin["id"], "admin")
    body = await _read_json_body(request)
    password = body.get("password")
    if not isinstance(password, str):
        raise ServiceError("validation_error", "password majburiy.", 400)
    return JSONResponse(auth.admin_reset_password(user_id, password, admin["id"]), headers=HEADERS)


@router.get("/admin/kafedra")
def list_kafedra(request: Request):
    admin = auth.require_admin(request)
    rate_limit.enforce(admin["id"], "admin")
    rows = departments.listing(None)
    return JSONResponse({"items": [{"id": str(row["id"]), "nomi": _nomi_object(row), "qisqa_kodi": row["qisqa_kodi"],
                                    "created_at": row["created_at"].isoformat()} for row in rows]}, headers=HEADERS)


@router.post("/admin/kafedra")
async def create_kafedra(request: Request):
    admin = await run_in_threadpool(auth.require_admin, request)
    rate_limit.enforce(admin["id"], "admin")
    body = await _read_json_body(request)
    nomi, qisqa_kodi = body.get("nomi"), body.get("qisqa_kodi")
    nomi_ru, nomi_en, nomi_ar = body.get("nomi_ru"), body.get("nomi_en"), body.get("nomi_ar")
    if not isinstance(nomi, str) or not isinstance(qisqa_kodi, str):
        raise ServiceError("validation_error", "nomi/qisqa_kodi majburiy.", 400)
    try:
        kafedra_id = departments.add(None, nomi, qisqa_kodi, nomi_ru, nomi_en, nomi_ar)
    except ValueError as error:
        # The duplicate-code case raises ServiceError(409) directly and
        # passes through untouched; only the length/blank validation at the
        # top of departments.add() still raises a plain ValueError here.
        raise ServiceError("validation_error", str(error), 400) from None
    return JSONResponse({"id": str(kafedra_id), "nomi": {"uz": nomi, "ru": nomi_ru, "en": nomi_en, "ar": nomi_ar},
                        "qisqa_kodi": qisqa_kodi}, headers=HEADERS, status_code=201)


@router.post("/admin/kafedra/{kafedra_id}")
async def update_kafedra(request: Request, kafedra_id: str):
    admin = await run_in_threadpool(auth.require_admin, request)
    rate_limit.enforce(admin["id"], "admin")
    body = await _read_json_body(request)
    nomi, qisqa_kodi = body.get("nomi"), body.get("qisqa_kodi")
    nomi_ru, nomi_en, nomi_ar = body.get("nomi_ru"), body.get("nomi_en"), body.get("nomi_ar")
    if not isinstance(nomi, str) or not isinstance(qisqa_kodi, str):
        raise ServiceError("validation_error", "nomi/qisqa_kodi majburiy.", 400)
    try:
        departments.update(None, kafedra_id, nomi, qisqa_kodi, nomi_ru, nomi_en, nomi_ar)
    except ValueError as error:
        # Same idiom as create_kafedra: only the length/blank validation
        # raises a plain ValueError here, the duplicate-code and not-found
        # cases raise ServiceError directly and pass through untouched.
        raise ServiceError("validation_error", str(error), 400) from None
    return JSONResponse({"id": kafedra_id, "nomi": {"uz": nomi, "ru": nomi_ru, "en": nomi_en, "ar": nomi_ar},
                        "qisqa_kodi": qisqa_kodi}, headers=HEADERS)


@router.get("/admin/fan")
def list_fan(request: Request):
    admin = auth.require_admin(request)
    rate_limit.enforce(admin["id"], "admin")
    rows = subjects.listing(None)
    return JSONResponse({"items": [{"id": str(row["id"]), "nomi": _nomi_object(row), "qisqa_kodi": row["qisqa_kodi"],
                                    "created_at": row["created_at"].isoformat()} for row in rows]}, headers=HEADERS)


@router.post("/admin/fan")
async def create_fan(request: Request):
    admin = await run_in_threadpool(auth.require_admin, request)
    rate_limit.enforce(admin["id"], "admin")
    body = await _read_json_body(request)
    nomi, qisqa_kodi = body.get("nomi"), body.get("qisqa_kodi")
    nomi_ru, nomi_en, nomi_ar = body.get("nomi_ru"), body.get("nomi_en"), body.get("nomi_ar")
    if not isinstance(nomi, str) or not isinstance(qisqa_kodi, str):
        raise ServiceError("validation_error", "nomi/qisqa_kodi majburiy.", 400)
    try:
        fan_id = subjects.add(None, nomi, qisqa_kodi, nomi_ru, nomi_en, nomi_ar)
    except ValueError as error:
        raise ServiceError("validation_error", str(error), 400) from None
    return JSONResponse({"id": str(fan_id), "nomi": {"uz": nomi, "ru": nomi_ru, "en": nomi_en, "ar": nomi_ar},
                        "qisqa_kodi": qisqa_kodi}, headers=HEADERS, status_code=201)


@router.post("/admin/fan/{fan_id}")
async def update_fan(request: Request, fan_id: str):
    admin = await run_in_threadpool(auth.require_admin, request)
    rate_limit.enforce(admin["id"], "admin")
    body = await _read_json_body(request)
    nomi, qisqa_kodi = body.get("nomi"), body.get("qisqa_kodi")
    nomi_ru, nomi_en, nomi_ar = body.get("nomi_ru"), body.get("nomi_en"), body.get("nomi_ar")
    if not isinstance(nomi, str) or not isinstance(qisqa_kodi, str):
        raise ServiceError("validation_error", "nomi/qisqa_kodi majburiy.", 400)
    try:
        subjects.update(None, fan_id, nomi, qisqa_kodi, nomi_ru, nomi_en, nomi_ar)
    except ValueError as error:
        raise ServiceError("validation_error", str(error), 400) from None
    return JSONResponse({"id": fan_id, "nomi": {"uz": nomi, "ru": nomi_ru, "en": nomi_en, "ar": nomi_ar},
                        "qisqa_kodi": qisqa_kodi}, headers=HEADERS)


@router.post("/admin/translate")
async def translate(request: Request):
    """Kafedra/fan nomi uchun umumiy tarjima -- DeepL (backend/translation.py)
    orqali o'zbekchadan ru/en/ar'ga. Admin buni ANIQ bosadi (Create/Edit
    dialogidagi "Avtomatik tarjima" tugmasi) -- hech qachon avtomatik/sezilmas
    ravishda chaqirilmaydi, shu bilan DeepL uzilishi kafedra/fan
    yaratish/tahrirlashni hech qachon bloklamaydi.
    """
    admin = await run_in_threadpool(auth.require_admin, request)
    rate_limit.enforce(admin["id"], "admin")
    body = await _read_json_body(request)
    text = body.get("text")
    if not isinstance(text, str) or not text.strip():
        raise ServiceError("validation_error", "text majburiy.", 400)
    result = await run_in_threadpool(translation.translate_name, text)
    return JSONResponse(result, headers=HEADERS)


@router.get("/admin/metrics")
def metrics(request: Request):
    admin = auth.require_super_admin(request)
    rate_limit.enforce(admin["id"], "admin")
    return JSONResponse(auth.platform_metrics(), headers=HEADERS)


@router.get("/admin/sessions")
def sessions(request: Request, page: int = 1):
    admin = auth.require_super_admin(request)
    rate_limit.enforce(admin["id"], "admin")
    return JSONResponse(auth.list_all_sessions(page), headers=HEADERS)


@router.get("/admin/audit")
def audit(request: Request, page: int = 1):
    admin = auth.require_super_admin(request)
    rate_limit.enforce(admin["id"], "admin")
    return JSONResponse(auth.list_audit(page), headers=HEADERS)
