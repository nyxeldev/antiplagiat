"""Fan (subject) CRUD -- a brand-new, site-wide taxonomy added alongside
kafedra (not scoped to one), optionally tagged onto a corpus document
(backend/corpus.py's fan_id). Mirrors backend/departments.py's shape
exactly -- no assign_user() equivalent, since a fan is never attached to an
account, only to a document.
"""
import uuid

from psycopg.errors import UniqueViolation

from backend.persistence import ServiceError, database

NAME_MAX = 300
CODE_MAX = 32


def _clean_translation(value):
    value = (value or "").strip()
    if not value:
        return None
    if len(value) > NAME_MAX:
        raise ValueError(f"Tarjima matni {NAME_MAX} belgidan oshmasligi kerak.")
    return value


def add(config, nomi, qisqa_kodi, nomi_ru=None, nomi_en=None, nomi_ar=None):
    nomi, qisqa_kodi = nomi.strip(), qisqa_kodi.strip()
    if not nomi or len(nomi) > NAME_MAX:
        raise ValueError(f"Fan nomi bo‘sh bo‘lmasligi va {NAME_MAX} belgidan oshmasligi kerak.")
    if not qisqa_kodi or len(qisqa_kodi) > CODE_MAX:
        raise ValueError(f"Qisqa kod bo‘sh bo‘lmasligi va {CODE_MAX} belgidan oshmasligi kerak.")
    nomi_ru, nomi_en, nomi_ar = _clean_translation(nomi_ru), _clean_translation(nomi_en), _clean_translation(nomi_ar)
    fan_id = uuid.uuid4()
    with database(config) as conn:
        try:
            conn.execute("INSERT INTO antiplagiat.fan(id,nomi,qisqa_kodi,nomi_ru,nomi_en,nomi_ar) VALUES (%s,%s,%s,%s,%s,%s)",
                         (fan_id, nomi, qisqa_kodi, nomi_ru, nomi_en, nomi_ar))
        except UniqueViolation as error:
            if (error.diag.schema_name == "antiplagiat" and error.diag.table_name == "fan"
                    and error.diag.constraint_name == "fan_qisqa_kodi_key"):
                raise ServiceError("fan_duplicate", "Bu qisqa kod allaqachon band.", 409) from None
            raise
    return fan_id


def update(config, fan_id, nomi, qisqa_kodi, nomi_ru=None, nomi_en=None, nomi_ar=None):
    nomi, qisqa_kodi = nomi.strip(), qisqa_kodi.strip()
    if not nomi or len(nomi) > NAME_MAX:
        raise ValueError(f"Fan nomi bo‘sh bo‘lmasligi va {NAME_MAX} belgidan oshmasligi kerak.")
    if not qisqa_kodi or len(qisqa_kodi) > CODE_MAX:
        raise ValueError(f"Qisqa kod bo‘sh bo‘lmasligi va {CODE_MAX} belgidan oshmasligi kerak.")
    nomi_ru, nomi_en, nomi_ar = _clean_translation(nomi_ru), _clean_translation(nomi_en), _clean_translation(nomi_ar)
    try:
        fan_id = uuid.UUID(str(fan_id))
    except (ValueError, TypeError, AttributeError):
        raise ServiceError("not_found", "Bunday fan topilmadi.", 404) from None
    with database(config) as conn:
        try:
            row = conn.execute(
                "UPDATE antiplagiat.fan SET nomi=%s, qisqa_kodi=%s, nomi_ru=%s, nomi_en=%s, nomi_ar=%s WHERE id=%s RETURNING id",
                (nomi, qisqa_kodi, nomi_ru, nomi_en, nomi_ar, fan_id)).fetchone()
        except UniqueViolation as error:
            if (error.diag.schema_name == "antiplagiat" and error.diag.table_name == "fan"
                    and error.diag.constraint_name == "fan_qisqa_kodi_key"):
                raise ServiceError("fan_duplicate", "Bu qisqa kod allaqachon band.", 409) from None
            raise
    if not row:
        raise ServiceError("not_found", "Bunday fan topilmadi.", 404)
    return row["id"]


def listing(config):
    with database(config) as conn:
        rows = conn.execute(
            "SELECT id, nomi, qisqa_kodi, nomi_ru, nomi_en, nomi_ar, created_at"
            " FROM antiplagiat.fan ORDER BY nomi").fetchall()
    return rows
