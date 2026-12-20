"""Kafedra (department) CLI operations -- roles-phase1 (docs/decisions.md
Sect.18). This module only lets an operator create kafedralar and assign
accounts to them, via backend.manage's CLI. Department-level SCOPING of what
a kafedra_mudiri sees (corpus documents, not accounts) lives in
backend/corpus.py's manager_scope() -- docs/decisions.md Sect.19.
"""
import uuid

from psycopg.errors import UniqueViolation

from backend.persistence import ServiceError, database

NAME_MAX = 300
CODE_MAX = 32


def _clean_translation(value):
    """nomi_ru/en/ar are optional -- blank/missing means "not translated
    yet", stored as NULL rather than an empty string (so the frontend's
    nomi.uz fallback kicks in instead of showing a blank name)."""
    value = (value or "").strip()
    if not value:
        return None
    if len(value) > NAME_MAX:
        raise ValueError(f"Tarjima matni {NAME_MAX} belgidan oshmasligi kerak.")
    return value


def add(config, nomi, qisqa_kodi, nomi_ru=None, nomi_en=None, nomi_ar=None):
    nomi, qisqa_kodi = nomi.strip(), qisqa_kodi.strip()
    if not nomi or len(nomi) > NAME_MAX:
        raise ValueError(f"Kafedra nomi bo‘sh bo‘lmasligi va {NAME_MAX} belgidan oshmasligi kerak.")
    if not qisqa_kodi or len(qisqa_kodi) > CODE_MAX:
        raise ValueError(f"Qisqa kod bo‘sh bo‘lmasligi va {CODE_MAX} belgidan oshmasligi kerak.")
    nomi_ru, nomi_en, nomi_ar = _clean_translation(nomi_ru), _clean_translation(nomi_en), _clean_translation(nomi_ar)
    kafedra_id = uuid.uuid4()
    with database(config) as conn:
        # Handled inside the transaction, as a ServiceError not a ValueError:
        # database() turns any psycopg.Error OR ValueError into a generic
        # 503, so a duplicate must be classified with a type it lets through
        # before it escapes (see backend/corpus.py's add_document() for the
        # same idiom).
        try:
            conn.execute("INSERT INTO antiplagiat.kafedra(id,nomi,qisqa_kodi,nomi_ru,nomi_en,nomi_ar) VALUES (%s,%s,%s,%s,%s,%s)",
                         (kafedra_id, nomi, qisqa_kodi, nomi_ru, nomi_en, nomi_ar))
        except UniqueViolation as error:
            if (error.diag.schema_name == "antiplagiat" and error.diag.table_name == "kafedra"
                    and error.diag.constraint_name == "kafedra_qisqa_kodi_key"):
                raise ServiceError("kafedra_duplicate", "Bu qisqa kod allaqachon band.", 409) from None
            raise
    return kafedra_id


def update(config, kafedra_id, nomi, qisqa_kodi, nomi_ru=None, nomi_en=None, nomi_ar=None):
    nomi, qisqa_kodi = nomi.strip(), qisqa_kodi.strip()
    if not nomi or len(nomi) > NAME_MAX:
        raise ValueError(f"Kafedra nomi bo‘sh bo‘lmasligi va {NAME_MAX} belgidan oshmasligi kerak.")
    if not qisqa_kodi or len(qisqa_kodi) > CODE_MAX:
        raise ValueError(f"Qisqa kod bo‘sh bo‘lmasligi va {CODE_MAX} belgidan oshmasligi kerak.")
    nomi_ru, nomi_en, nomi_ar = _clean_translation(nomi_ru), _clean_translation(nomi_en), _clean_translation(nomi_ar)
    try:
        kafedra_id = uuid.UUID(str(kafedra_id))
    except (ValueError, TypeError, AttributeError):
        raise ServiceError("not_found", "Bunday kafedra topilmadi.", 404) from None
    with database(config) as conn:
        try:
            row = conn.execute(
                "UPDATE antiplagiat.kafedra SET nomi=%s, qisqa_kodi=%s, nomi_ru=%s, nomi_en=%s, nomi_ar=%s WHERE id=%s RETURNING id",
                (nomi, qisqa_kodi, nomi_ru, nomi_en, nomi_ar, kafedra_id)).fetchone()
        except UniqueViolation as error:
            if (error.diag.schema_name == "antiplagiat" and error.diag.table_name == "kafedra"
                    and error.diag.constraint_name == "kafedra_qisqa_kodi_key"):
                raise ServiceError("kafedra_duplicate", "Bu qisqa kod allaqachon band.", 409) from None
            raise
    if not row:
        raise ServiceError("not_found", "Bunday kafedra topilmadi.", 404)
    return row["id"]


def listing(config):
    with database(config) as conn:
        rows = conn.execute(
            "SELECT id, nomi, qisqa_kodi, nomi_ru, nomi_en, nomi_ar, created_at"
            " FROM antiplagiat.kafedra ORDER BY nomi").fetchall()
    return rows


def assign_user(config, username, qisqa_kodi):
    with database(config) as conn:
        kafedra = conn.execute("SELECT id FROM antiplagiat.kafedra WHERE qisqa_kodi=%s",
                               (qisqa_kodi.strip(),)).fetchone()
        if not kafedra:
            raise ValueError("Bunday qisqa koddagi kafedra topilmadi.")
        row = conn.execute(
            "UPDATE antiplagiat.users SET kafedra_id=%s WHERE username=%s RETURNING id",
            (kafedra["id"], username)).fetchone()
    if not row:
        raise ValueError("Bunday akkaunt topilmadi.")
    return row["id"]
