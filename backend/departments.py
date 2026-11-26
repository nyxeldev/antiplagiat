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


def add(config, nomi, qisqa_kodi):
    nomi, qisqa_kodi = nomi.strip(), qisqa_kodi.strip()
    if not nomi or len(nomi) > NAME_MAX:
        raise ValueError(f"Kafedra nomi bo‘sh bo‘lmasligi va {NAME_MAX} belgidan oshmasligi kerak.")
    if not qisqa_kodi or len(qisqa_kodi) > CODE_MAX:
        raise ValueError(f"Qisqa kod bo‘sh bo‘lmasligi va {CODE_MAX} belgidan oshmasligi kerak.")
    kafedra_id = uuid.uuid4()
    with database(config) as conn:
        # Handled inside the transaction, as a ServiceError not a ValueError:
        # database() turns any psycopg.Error OR ValueError into a generic
        # 503, so a duplicate must be classified with a type it lets through
        # before it escapes (see backend/corpus.py's add_document() for the
        # same idiom).
        try:
            conn.execute("INSERT INTO antiplagiat.kafedra(id,nomi,qisqa_kodi) VALUES (%s,%s,%s)",
                         (kafedra_id, nomi, qisqa_kodi))
        except UniqueViolation as error:
            if (error.diag.schema_name == "antiplagiat" and error.diag.table_name == "kafedra"
                    and error.diag.constraint_name == "kafedra_qisqa_kodi_key"):
                raise ServiceError("kafedra_duplicate", "Bu qisqa kod allaqachon band.", 409) from None
            raise
    return kafedra_id


def listing(config):
    """roles-phase1 Sect.32: admin panelning "Kafedralar" jadvali uchun har
    bir kafedraga biriktirilgan foydalanuvchilar sonini va (bo'lsa) birinchi
    kafedra_mudiri hisobini ham qaytaradi -- ikkisi ham faqat o'qish, yangi
    grant talab qilmaydi (users_select allaqachon butun jadvalni qamraydi).
    """
    with database(config) as conn:
        rows = conn.execute(
            "SELECT k.id, k.nomi, k.qisqa_kodi, k.created_at, count(u.id) AS user_count,"
            " m.id AS mudiri_id, m.username AS mudiri_username, m.full_name AS mudiri_full_name"
            " FROM antiplagiat.kafedra k"
            " LEFT JOIN antiplagiat.users u ON u.kafedra_id = k.id"
            " LEFT JOIN LATERAL (SELECT id, username, full_name FROM antiplagiat.users"
            "  WHERE kafedra_id = k.id AND role = 'kafedra_mudiri' ORDER BY username LIMIT 1) m ON true"
            " GROUP BY k.id, m.id, m.username, m.full_name ORDER BY k.nomi").fetchall()
    return rows


def rename(config, kafedra_id, nomi):
    nomi = nomi.strip() if isinstance(nomi, str) else ""
    if not nomi or len(nomi) > NAME_MAX:
        raise ValueError(f"Kafedra nomi bo‘sh bo‘lmasligi va {NAME_MAX} belgidan oshmasligi kerak.")
    try:
        kafedra_id = uuid.UUID(str(kafedra_id))
    except (ValueError, TypeError, AttributeError):
        raise ServiceError("not_found", "Kafedra topilmadi.", 404) from None
    with database(config) as conn:
        row = conn.execute("UPDATE antiplagiat.kafedra SET nomi=%s WHERE id=%s RETURNING id, nomi",
                           (nomi, kafedra_id)).fetchone()
    if not row:
        raise ServiceError("not_found", "Kafedra topilmadi.", 404)
    return {"id": str(row["id"]), "nomi": row["nomi"]}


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
