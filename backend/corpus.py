"""Internal permission-based corpus: storage, PostgreSQL FTS candidate retrieval
and the redaction that keeps full corpus text out of non-admin responses.

Parsing never happens here. Uploaded files are extracted by the sandboxed worker
(backend/comparison/worker.py); this module only stores and reads already
extracted text, so the parser keeps its own resource limits and the database
credentials stay out of the worker process.
"""
import hashlib
import uuid

from psycopg.errors import UniqueViolation
from psycopg.types.json import Jsonb

from backend.comparison.matching import NORMALIZATION_VERSION, compare, tokenize
from backend.comparison.uz_latin_v3 import stem_text
from backend.persistence import ServiceError, database

RETRIEVAL_POLICY = "pg-fts-candidate-v1"
FTS_CONFIGURATION = "simple"
# "v2" (default, the running application's only behaviour) reads the
# uz-latin-v2 `fts` column built straight from chunk_text. "v3" is opt-in --
# today only scripts/eval_retrieval.py passes it -- and reads `fts_v3`,
# built from chunk_text run through the rule-based stripper in
# backend/comparison/uz_latin_v3.py. Neither touches extracted_text,
# segments or offsets; both are retrieval-only.
NORMALIZATIONS = ("v2", "v3")

# A ~40 token window with ~20 token overlap keeps every five-token shingle whole
# inside at least one chunk, so a borrowed sentence cannot fall between chunks.
CHUNK_TOKENS = 40
CHUNK_OVERLAP_TOKENS = 20
# Query windows are built the same way but sampled, so a long document costs a
# bounded number of tsquery evaluations.
QUERY_WINDOW_TOKENS = 40
MAX_QUERY_WINDOWS = 12
DEFAULT_CANDIDATES = 5
MAX_CANDIDATES = 10
# Real institutional documents (seen 2026-12-24 testing with actual student
# practice-report submissions) share a boilerplate header/footer across
# nearly every document in the corpus ("O'zbekiston Respublikasi", "Oliy
# ta'lim, fan va innovatsiyalar vazirligi", ...). candidates()'s AND->OR
# tsquery rewrite (needed for overlap ranking, see its own docstring) means
# a query window built only from such function/boilerplate words matches
# almost every chunk in the corpus -- confirmed directly: one such window
# alone matched 4730 of 5023 chunks in a 21-document local corpus. That
# blew well past the old 5s timeout (QueryCanceled, surfaced to the caller
# as an opaque "database_unavailable" 503) even though the database itself
# was healthy, and will only get more likely as a real corpus grows.
# QUERY_STOPWORDS (below) keeps the worst offenders out of query windows
# before they ever reach plainto_tsquery; RETRIEVAL_TIMEOUT_MS is raised
# as a second line of defense for whatever this list doesn't catch. Neither
# touches the stored `fts`/`fts_v3` columns or the indexed side -- a
# document already IN the corpus still retrieves the same as before, and a
# proper fix (a real stopword-aware FTS configuration, which needs a
# migration to rebuild those generated columns) is tracked separately.
QUERY_STOPWORDS = frozenset((
    "va", "yoki", "ham", "lekin", "ammo", "balki", "chunki", "shuning", "uchun",
    "bilan", "bo'yicha", "haqida", "orqali", "sababli", "natijasida",
    "bu", "shu", "u", "ular", "biz", "siz", "men", "sen", "o'z", "o'zi",
    "bir", "edi", "emas", "ekan", "kerak", "mumkin", "bo'ladi", "bo'lib",
    "qiladi", "qilib", "qilingan", "degan", "deb",
    "respublikasi", "vazirligi", "akademiyasi", "yo'nalishi", "ta'lim",
    "fan", "innovatsiyalar", "bakalavr", "guruh", "talabasi", "shartnoma",
    "yili", "yil", "yilgi", "sanasi", "raqami", "son",
))
RETRIEVAL_TIMEOUT_MS = 15000
# Non-admin readers only ever see the matched run plus bounded context.
CORPUS_CONTEXT_CHARS = 200
CORPUS_MATCH_CHARS = 1200
CORPUS_EXCERPT_BUDGET = 20_000
# A flat per-side cap alone can expose nearly a whole short document: a 200-char
# window on each side of a short match can cover everything outside the match.
# This second cap limits context to a fraction of what is actually available on
# that side (outside the match), so some of a short document's text always
# stays hidden even when the flat cap alone would not have limited it.
CORPUS_CONTEXT_FRACTION = 0.5
# Per-user x per-document cumulative cap on MATCH TEXT (not context) shown
# across SEPARATE reports -- closes docs/decisions.md Sect.2's "unlimited
# aggregation" gap. Shape: a fraction of the document's own size, clamped
# between a floor and a ceiling (see redact()'s docstring for the reasoning
# behind each number).
CORPUS_DOCUMENT_BUDGET_FRACTION = 0.15
CORPUS_DOCUMENT_BUDGET_FLOOR = CORPUS_MATCH_CHARS
CORPUS_DOCUMENT_BUDGET_CEILING = 6_000
BUDGET_EXHAUSTED_REASON = (
    "Bu korpus hujjati bo‘yicha sizga ko‘rsatish byudjeti tugadi: moslik va foiz "
    "hamon ko‘rinadi, lekin matn parchasi endi berilmaydi. Byudjet avvalgi "
    "hisobotni qayta ochishda sarflanmaydi -- faqat yangi tekshiruv yaratilganda."
)
DOC_TYPES = ("bmi", "dissertatsiya", "kurs_ishi", "maqola", "boshqa")
# "excerpt" (default): a reader may see the matched passage plus bounded
# context for this corpus source, as redact() already does today.
# "metadata_only": the author has restricted text display. The document still
# participates in retrieval and its coverage still counts toward the overall
# percentage (compare() never looks at visibility), but redact() withholds
# every excerpt and matched passage for it -- only metadata (title, author,
# year, coverage percent, match count) ever reaches a reader.
VISIBILITIES = ("excerpt", "metadata_only")
RESTRICTED_REASON = "Muallif matn ko‘rsatilishini cheklagan."
# "approved" (default): participates in retrieval, same as every document
# added before this existed. "pending": a teacher's submission, fully stored
# but excluded from candidates() until a corpus_manager/admin reviews it --
# see migration 005. "rejected": reviewed and declined; reject() also moves
# status to "withdrawn" and purges the text, reusing withdraw()'s mechanics
# rather than a second purge path.
REVIEW_STATUSES = ("pending", "approved", "rejected")
PAGE_SIZE = 20
# roles-phase1 2-bosqich kengaytmasi: admin/super_admin panelida kafedra
# bo'yicha ko'rinishni so'rashda "umumiy" (kafedrasiz) bo'limni tanlash uchun
# sentinel -- haqiqiy kafedra identifikatori hech qachon bu qiymatga teng
# bo'la olmaydi (UUID), shu sababli chalkashlik yo'q. manager_scope() ga
# qarang.
UMUMIY_SCOPE = "umumiy"


class CorpusError(ServiceError):
    """Corpus specific failure that is already safe to show to a caller."""


def digest_text(data):
    return hashlib.sha256(data).hexdigest()


def chunk_document(text, tokens, chunk_tokens=CHUNK_TOKENS, overlap_tokens=CHUNK_OVERLAP_TOKENS):
    """Fixed token windows mapped back to original character offsets.

    chunk_tokens/overlap_tokens default to the runtime constants, so every
    caller in the running application (HTTP ingest, CLI) is unaffected; the
    retrieval evaluation harness (scripts/eval_retrieval.py) is the only
    caller that passes other values, to A/B a different chunk window.
    """
    step = chunk_tokens - overlap_tokens
    chunks = []
    for index, start in enumerate(range(0, max(len(tokens) - overlap_tokens, 1), step)):
        window = tokens[start:start + chunk_tokens]
        if not window:
            break
        char_start, char_end = window[0]["start"], window[-1]["end"]
        chunks.append({"chunk_index": index, "char_start": char_start, "char_end": char_end,
                       "token_start": start, "token_end": start + len(window),
                       "chunk_text": text[char_start:char_end]})
        if start + chunk_tokens >= len(tokens):
            break
    return chunks


def query_windows(tokens, normalization="v2", text=None):
    """Evenly sampled windows of the checked document, as plain query phrases.

    normalization="v3" runs each phrase through the uz-latin-v3 stripper so
    the query side matches what was indexed into fts_v3. It needs `text`
    (the original string `tokens` was produced from) to build each window
    from the ORIGINAL casing at those offsets, not `t["value"]" -- that
    value is already casefolded by matching.tokenize(), and stemming a
    casefolded word is not the same operation as stemming the original one:
    uz_latin_v3's proper-noun guard reads the leading letter's case, so
    stemming the casefolded value would silently skip that guard on every
    query (see docs/benchmarks/uz-morph-v3.md, C2, for the bug this fixes
    and the measured mismatch it caused between what got indexed and what a
    verbatim query for the same text produced).
    """
    if len(tokens) <= QUERY_WINDOW_TOKENS:
        windows = [tokens]
    else:
        starts = sorted({round(i * (len(tokens) - QUERY_WINDOW_TOKENS) / (MAX_QUERY_WINDOWS - 1))
                         for i in range(MAX_QUERY_WINDOWS)})
        windows = [tokens[s:s + QUERY_WINDOW_TOKENS] for s in starts]
    # Drop function/boilerplate words before they reach plainto_tsquery: candidates()'s
    # AND->OR rewrite means one such word in a window can match almost the whole corpus
    # (see QUERY_STOPWORDS's own comment). Keep the original window if filtering would
    # empty it -- an all-stopword window still beats sending no query at all.
    filtered = [[t for t in w if t["value"] not in QUERY_STOPWORDS] or w for w in windows]
    if normalization == "v3":
        if text is None:
            raise ValueError("normalization='v3' requires the original text (for its casing)")
        return [stem_text(" ".join(text[t["start"]:t["end"]] for t in w)) for w in filtered]
    return [" ".join(t["value"] for t in w) for w in filtered]


def metadata_errors(metadata):
    problems = []
    if not str(metadata.get("title", "")).strip():
        problems.append("Sarlavha majburiy.")
    if not str(metadata.get("permission_basis", "")).strip():
        problems.append("Ruxsat asosi majburiy; usiz hujjat korpusga kirmaydi.")
    if metadata.get("doc_type") not in DOC_TYPES:
        problems.append("Hujjat turi noto‘g‘ri: " + "/".join(DOC_TYPES) + ".")
    if (metadata.get("visibility") or "excerpt") not in VISIBILITIES:
        problems.append("Ko‘rinish darajasi noto‘g‘ri: " + "/".join(VISIBILITIES) + ".")
    year = metadata.get("year")
    if year is not None and not (isinstance(year, int) and 1900 <= year <= 2300):
        problems.append("Yil 1900–2300 oralig‘ida bo‘lishi kerak.")
    for field, limit in (("title", 300), ("author_display", 300), ("source_note", 2000),
                         ("permission_basis", 2000), ("language_hint", 32), ("original_filename", 300)):
        if len(str(metadata.get(field, "") or "")) > limit:
            problems.append(f"{field} uzunligi {limit} belgidan oshmasligi kerak.")
    return problems


def add_document(metadata, extracted, uploaded_by, raw_bytes, config=None,
                 chunk_tokens=CHUNK_TOKENS, overlap_tokens=CHUNK_OVERLAP_TOKENS, document_id=None,
                 review_status="approved", kafedra_id=None, fan_id=None):
    """Store one already extracted document together with its retrieval chunks.

    document_id defaults to a fresh random uuid4, as before. The retrieval
    evaluation harness is the only caller that passes a fixed uuid5 (derived
    from the benchmark manifest's own document id), so that the ranking tie
    break on corpus_document_id in candidates() is reproducible across runs,
    not dependent on a freshly randomised id each time.

    review_status is never taken from metadata (client-supplied, multipart
    text fields): it is a keyword the calling endpoint sets itself, "approved"
    for the existing admin/corpus_manager upload path (unchanged default) and
    "pending" for a teacher's submission -- a client can never approve its
    own upload by sending a form field.

    kafedra_id (roles-phase1 Sect.19) is likewise never client-supplied: the
    calling endpoint passes the UPLOADER's own users.kafedra_id at the moment
    of upload (None if the uploader has none, e.g. admin/super_admin) -- it is
    "frozen" into the document, not re-derived later if the uploader's own
    kafedra_id later changes. None means the document is "umumiy" (shared),
    visible to every kafedra_mudiri regardless of their own kafedra.

    fan_id (subject tag) has no such trust rule -- unlike kafedra_id, it is
    not a permission boundary, so the calling endpoint passes whatever the
    uploader themselves picked (see resolve_upload_fan_id()).
    """
    problems = metadata_errors(metadata)
    if problems:
        raise CorpusError("corpus_metadata", " ".join(problems), 400)
    tokens = tokenize(extracted["text"])
    chunks = chunk_document(extracted["text"], tokens, chunk_tokens, overlap_tokens)
    if not chunks:
        raise CorpusError("corpus_empty", "Hujjatdan indekslanadigan matn olinmadi.", 422)
    document_id = document_id or uuid.uuid4()
    row = (document_id, str(metadata["title"]).strip(), str(metadata.get("author_display", "") or ""),
           metadata["doc_type"], metadata.get("year"), str(metadata.get("language_hint") or "uz"),
           str(metadata.get("source_note", "") or ""), str(metadata["permission_basis"]).strip(),
           uploaded_by, str(metadata.get("original_filename", "") or extracted.get("name", "")),
           digest_text(raw_bytes), extracted["text"], NORMALIZATION_VERSION,
           len(extracted["text"]), len(tokens), Jsonb(extracted["segments"]),
           metadata.get("visibility") or "excerpt", review_status, kafedra_id, fan_id)
    with database(config) as conn:
        # Handled inside the transaction: database() turns any psycopg.Error into a
        # generic 503, so a duplicate must be classified before it escapes.
        try:
            conn.execute(
                "INSERT INTO antiplagiat.corpus_documents(id,title,author_display,doc_type,year,"
                "language_hint,source_note,permission_basis,uploaded_by_user_id,original_filename,"
                "content_sha256,extracted_text,extraction_policy,char_count,token_count,segments,"
                "visibility,review_status,kafedra_id,fan_id)"
                " VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)", row)
            conn.cursor().executemany(
                "INSERT INTO antiplagiat.corpus_chunks(id,corpus_document_id,chunk_index,char_start,"
                "char_end,token_start,token_end,chunk_text,chunk_text_uz_latin_v3)"
                " VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
                [(uuid.uuid4(), document_id, c["chunk_index"], c["char_start"], c["char_end"],
                  c["token_start"], c["token_end"], c["chunk_text"], stem_text(c["chunk_text"]))
                 for c in chunks])
        except UniqueViolation as error:
            if error.diag.constraint_name == "corpus_documents_active_digest":
                raise CorpusError("corpus_duplicate", "Bu fayl korpusda allaqachon mavjud.", 409) from None
            raise
    return {"id": str(document_id), "chunk_count": len(chunks), "token_count": len(tokens),
            "char_count": len(extracted["text"]), "review_status": review_status}


def manager_scope(user, kafedra_id=None):
    """kafedra_mudiri is restricted to its own kafedra plus kafedrasiz
    ("umumiy", kafedra_id IS NULL) documents; admin/super_admin stay
    unrestricted BY DEFAULT, same as before roles-phase1 Sect.19. Splat the
    result into list_documents()/get_document()/withdraw()/approve()/
    reject()'s scope_active/scope_kafedra_id keywords.

    kafedra_id (roles-phase1 2-bosqich kengaytmasi, admin panelidagi kafedra
    bo'yicha ko'rish): admin/super_admin uchun ixtiyoriy, aniq skop so'rovi --
    ular kafedra_mudiri ko'radigan AYNAN BIR XIL skoplangan ko'rinishni,
    o'zlari tanlagan bitta kafedra (yoki UMUMIY_SCOPE orqali kafedrasiz
    "umumiy" bo'lim) bo'yicha oladi. kafedra_mudiri uchun bu parametr har
    doim e'tiborsiz qoldiriladi -- mijoz tomonidan yuborilgan qiymatga
    ishonib o'z kafedrasidan chetga chiqishga yo'l qo'yilmaydi.
    """
    if user.get("role") == "kafedra_mudiri":
        return {"scope_active": True, "scope_kafedra_id": user.get("kafedra_id")}
    if kafedra_id is None:
        return {}
    if kafedra_id == UMUMIY_SCOPE:
        return {"scope_active": True, "scope_kafedra_id": None}
    try:
        return {"scope_active": True, "scope_kafedra_id": str(uuid.UUID(str(kafedra_id)))}
    except (ValueError, TypeError, AttributeError):
        raise CorpusError("corpus_filter", "Kafedra identifikatori noto‘g‘ri.", 400) from None


def resolve_upload_kafedra_id(user, raw_kafedra_id=None):
    """Which kafedra_id a newly uploaded document should be frozen with.

    kafedra_mudiri/ustoz: the uploader's OWN kafedra_id always wins --
    raw_kafedra_id (a client-controlled upload field) is never trusted, same
    guarantee manager_scope() already makes for the listing's query param.

    admin/super_admin: have no kafedra_id of their own (always NULL), so an
    explicit, optional raw_kafedra_id picks where the document lands -- a
    real kafedra UUID, or UMUMIY_SCOPE/empty for kafedrasiz -- validated the
    same way manager_scope() validates its own kafedra_id parameter.
    """
    if user.get("role") not in ("admin", "super_admin"):
        return user.get("kafedra_id")
    raw = (raw_kafedra_id or "").strip()
    if not raw or raw == UMUMIY_SCOPE:
        return None
    try:
        return str(uuid.UUID(raw))
    except (ValueError, TypeError, AttributeError):
        raise CorpusError("corpus_metadata", "Kafedra identifikatori noto‘g‘ri.", 400) from None


def resolve_upload_fan_id(raw_fan_id=None):
    """Which fan_id (subject tag) a newly uploaded document carries. Unlike
    resolve_upload_kafedra_id(), there is no role branch at all -- fan isn't
    a permission boundary, so every uploader (admin, kafedra_mudiri, ustoz)
    may freely set any fan_id, including none/UMUMIY_SCOPE for "no subject
    assigned"."""
    raw = (raw_fan_id or "").strip()
    if not raw or raw == UMUMIY_SCOPE:
        return None
    try:
        return str(uuid.UUID(raw))
    except (ValueError, TypeError, AttributeError):
        raise CorpusError("corpus_metadata", "Fan identifikatori noto‘g‘ri.", 400) from None


def list_documents(page=1, status="active", config=None, *, review_status=None, uploaded_by=None,
                   scope_active=False, scope_kafedra_id=None, q=None, fan_id=None):
    """review_status and uploaded_by are additional, optional filters (None =
    unfiltered, backward compatible with every existing positional call).
    The moderation queue passes review_status="pending"; a teacher's own
    submissions view passes uploaded_by=<their id> so they never see another
    teacher's submissions.

    q (optional): case-insensitive substring match against title or
    author_display -- was previously done client-side over only the current
    page's already-fetched items (frontend/app/[locale]/corpus/page.tsx), so a
    match outside the visible page was silently missed. Searching server-side
    across the whole filtered set fixes that.

    scope_active/scope_kafedra_id (roles-phase1 Sect.19): when scope_active is
    True, only documents whose kafedra_id matches scope_kafedra_id OR is NULL
    ("umumiy") are returned -- see manager_scope(). scope_active defaults to
    False (unfiltered), so every existing caller/test is unaffected.

    Each item also carries uploaded_by_username/uploaded_by_full_name (LEFT
    JOIN -- never absent, since accounts are only ever disabled, never hard
    deleted, but LEFT rather than INNER all the same so a listing can never
    be silently shortened by a join). roles-phase1 2-bosqich kengaytmasi:
    kafedra_mudiri/admin's `/corpus` ko'rinishi endi manbalarni shu ustoz
    nomi bo'yicha guruhlaydi (frontend), shu uchun qo'shildi -- avval faqat
    `uploaded_by_user_id` (xom uuid) bor edi.

    Each item also carries kafedra_nomi/fan_nomi (LEFT JOIN against
    antiplagiat.kafedra/antiplagiat.fan, same pattern as manage.py's
    search_users()) -- needed once admin/super_admin can view every kafedra
    combined (unscoped), so a row stays identifiable by department; None
    for a kafedrasiz ("umumiy") document or one with no fan tagged. Both
    are {"uz","ru","en","ar"} objects -- this backend stays locale-agnostic
    (see backend/admin_api.py's _nomi_object()), the frontend picks which
    variant to show.

    fan_id (optional, no scoping/trust semantics -- see
    resolve_upload_fan_id()): None leaves fan unfiltered; UMUMIY_SCOPE
    matches only documents with no fan tagged; any other value is an exact
    fan_id match.
    """
    # Validated here so a direct call behaves the same as one routed by FastAPI.
    if status not in ("active", "withdrawn", "all"):
        raise CorpusError("corpus_filter", "Holat filtri noto‘g‘ri.", 400)
    if review_status is not None and review_status not in REVIEW_STATUSES:
        raise CorpusError("corpus_filter", "Ko‘rib chiqish holati filtri noto‘g‘ri.", 400)
    try:
        page = min(max(int(page), 1), 100_000)
    except (TypeError, ValueError):
        page = 1
    offset = (page - 1) * PAGE_SIZE
    needle = f"%{q}%" if q else None
    if fan_id is None:
        fan_filter_active, fan_filter_is_null, fan_filter_id = False, False, None
    elif fan_id == UMUMIY_SCOPE:
        fan_filter_active, fan_filter_is_null, fan_filter_id = True, True, None
    else:
        try:
            fan_filter_id = str(uuid.UUID(str(fan_id)))
        except (ValueError, TypeError, AttributeError):
            raise CorpusError("corpus_filter", "Fan identifikatori noto‘g‘ri.", 400) from None
        fan_filter_active, fan_filter_is_null = True, False
    with database(config) as conn:
        rows = conn.execute(
            "SELECT d.id,d.title,d.author_display,d.doc_type,d.year,d.language_hint,d.source_note,"
            "d.permission_basis,d.original_filename,d.content_sha256,d.char_count,d.token_count,d.status,"
            "d.review_status,d.rejection_reason,d.uploaded_by_user_id,d.kafedra_id,d.fan_id,d.created_at,d.withdrawn_at,"
            "u.username AS uploaded_by_username,u.full_name AS uploaded_by_full_name,"
            "k.nomi AS kafedra_nomi_uz,k.nomi_ru AS kafedra_nomi_ru,k.nomi_en AS kafedra_nomi_en,k.nomi_ar AS kafedra_nomi_ar,"
            "f.nomi AS fan_nomi_uz,f.nomi_ru AS fan_nomi_ru,f.nomi_en AS fan_nomi_en,f.nomi_ar AS fan_nomi_ar"
            " FROM antiplagiat.corpus_documents d LEFT JOIN antiplagiat.users u ON u.id=d.uploaded_by_user_id"
            " LEFT JOIN antiplagiat.kafedra k ON k.id=d.kafedra_id"
            " LEFT JOIN antiplagiat.fan f ON f.id=d.fan_id"
            " WHERE (%s='all' OR d.status=%s)"
            " AND (%s::text IS NULL OR d.review_status=%s) AND (%s::uuid IS NULL OR d.uploaded_by_user_id=%s)"
            " AND (NOT %s OR d.kafedra_id=%s OR d.kafedra_id IS NULL)"
            " AND (%s::text IS NULL OR d.title ILIKE %s OR d.author_display ILIKE %s)"
            " AND (NOT %s OR (%s AND d.fan_id IS NULL) OR (NOT %s AND d.fan_id=%s))"
            " ORDER BY d.created_at DESC,d.id DESC LIMIT %s OFFSET %s",
            (status, status, review_status, review_status, uploaded_by, uploaded_by,
             scope_active, scope_kafedra_id, needle, needle, needle,
             fan_filter_active, fan_filter_is_null, fan_filter_is_null, fan_filter_id,
             PAGE_SIZE + 1, offset)).fetchall()
    items = []
    for r in rows[:PAGE_SIZE]:
        item = {k: v for k, v in r.items() if k not in
                ("kafedra_nomi_uz", "kafedra_nomi_ru", "kafedra_nomi_en", "kafedra_nomi_ar",
                 "fan_nomi_uz", "fan_nomi_ru", "fan_nomi_en", "fan_nomi_ar")}
        item["id"] = str(r["id"])
        item["uploaded_by_user_id"] = str(r["uploaded_by_user_id"])
        item["kafedra_id"] = str(r["kafedra_id"]) if r["kafedra_id"] else None
        item["fan_id"] = str(r["fan_id"]) if r["fan_id"] else None
        item["created_at"] = r["created_at"].isoformat()
        item["withdrawn_at"] = r["withdrawn_at"].isoformat() if r["withdrawn_at"] else None
        item["kafedra_nomi"] = ({"uz": r["kafedra_nomi_uz"], "ru": r["kafedra_nomi_ru"],
                                 "en": r["kafedra_nomi_en"], "ar": r["kafedra_nomi_ar"]}
                                if r["kafedra_nomi_uz"] else None)
        item["fan_nomi"] = ({"uz": r["fan_nomi_uz"], "ru": r["fan_nomi_ru"],
                             "en": r["fan_nomi_en"], "ar": r["fan_nomi_ar"]}
                            if r["fan_nomi_uz"] else None)
        items.append(item)
    return {"page": page, "has_next": len(rows) > PAGE_SIZE, "items": items}


def withdraw(document_id, config=None, *, scope_active=False, scope_kafedra_id=None,
             scope_owner=None, scope_pending_only=False):
    """Take a document out of retrieval and purge its stored text.

    scope_active/scope_kafedra_id (roles-phase1 Sect.19): see manager_scope().
    A kafedra_mudiri outside the document's kafedra gets the same 404 as a
    genuinely missing id -- scoping never reveals that a document exists.

    scope_owner/scope_pending_only (roles-phase1 Sect.22): a teacher
    cancelling their OWN still-pending submission (corpus_api.py's
    /corpus/submissions/{id}/cancel) passes scope_owner=<their id> and
    scope_pending_only=True -- restricts this call to rows they themselves
    uploaded AND that no manager has reviewed yet, so it can never be used
    to pull down someone else's document or one already admitted into the
    shared corpus.
    """
    try:
        document_id = str(uuid.UUID(str(document_id)))
    except (ValueError, TypeError, AttributeError):
        raise CorpusError("corpus_not_found", "Korpus hujjati topilmadi.", 404) from None
    with database(config) as conn:
        row = conn.execute(
            "UPDATE antiplagiat.corpus_documents SET status='withdrawn',withdrawn_at=now(),"
            "updated_at=now(),extracted_text=NULL WHERE id=%s AND status='active'"
            " AND (NOT %s OR kafedra_id=%s OR kafedra_id IS NULL)"
            " AND (%s::uuid IS NULL OR uploaded_by_user_id=%s)"
            " AND (NOT %s OR review_status='pending') RETURNING id,title",
            (document_id, scope_active, scope_kafedra_id, scope_owner, scope_owner,
             scope_pending_only)).fetchone()
        if not row:
            raise CorpusError("corpus_not_found", "Korpus hujjati topilmadi yoki allaqachon chiqarilgan.", 404)
        conn.execute("UPDATE antiplagiat.corpus_chunks SET chunk_text='',chunk_text_uz_latin_v3=''"
                     " WHERE corpus_document_id=%s", (document_id,))
    return {"id": str(row["id"]), "title": row["title"], "status": "withdrawn"}


def get_document(document_id, config=None, *, scope_active=False, scope_kafedra_id=None):
    """Full record for one document, any status/review_status -- for a
    moderator to actually read before approving or rejecting it, and for a
    teacher to check their own submission. Never exposed to a plain reader:
    gated the same way as the rest of this module's write-side functions,
    by the caller (corpus_api.py's role checks).

    scope_active/scope_kafedra_id (roles-phase1 Sect.19): see manager_scope().
    """
    try:
        document_id = str(uuid.UUID(str(document_id)))
    except (ValueError, TypeError, AttributeError):
        raise CorpusError("corpus_not_found", "Korpus hujjati topilmadi.", 404) from None
    with database(config) as conn:
        row = conn.execute(
            "SELECT id,title,author_display,doc_type,year,language_hint,source_note,permission_basis,"
            "visibility,original_filename,content_sha256,extracted_text,char_count,token_count,"
            "status,review_status,rejection_reason,uploaded_by_user_id,kafedra_id,created_at,withdrawn_at"
            " FROM antiplagiat.corpus_documents WHERE id=%s"
            " AND (NOT %s OR kafedra_id=%s OR kafedra_id IS NULL)",
            (document_id, scope_active, scope_kafedra_id)).fetchone()
    if not row:
        raise CorpusError("corpus_not_found", "Korpus hujjati topilmadi.", 404)
    return {**row, "id": str(row["id"]), "uploaded_by_user_id": str(row["uploaded_by_user_id"]),
            "kafedra_id": str(row["kafedra_id"]) if row["kafedra_id"] else None,
            "created_at": row["created_at"].isoformat(),
            "withdrawn_at": row["withdrawn_at"].isoformat() if row["withdrawn_at"] else None}


# Same motivation as corpus_documents_active_digest's exact-duplicate rejection
# in add_document() above, but softer: two teachers of the same subject
# separately submitting the same (or near-identical) material is the common
# case this is meant to catch, and a near duplicate still needs a human's
# judgment call, not an automatic reject. 60%: high enough that two unrelated
# documents sharing ordinary boilerplate (see QUERY_STOPWORDS's own comment
# on how common this is in real submissions) do not trip it, low enough to
# still catch a lightly reworded copy of the same source material.
DUPLICATE_COVERAGE_THRESHOLD = 60.0
# Deliberately higher than candidates()'s DEFAULT_CANDIDATES (5): that retrieval
# searches the WHOLE corpus, so a tight limit matters for both cost and quality.
# find_similar() is already narrowed to one kafedra (or the kafedrasiz pool) by
# its own SQL, a far smaller candidate set, so the cost of a wider net is
# negligible -- and a wider net is needed here: live verification against the
# real dev corpus showed an actual near-duplicate pair ranked LAST among 13
# retrieval candidates (ts_rank sums across common Uzbek academic filler words
# in unrelated documents outranked the true duplicate's narrower, more specific
# overlap), so a limit of 5 silently missed it while compare() itself scored it
# at 97%+ coverage once it was even considered.
SIMILARITY_CANDIDATES = 20


def find_similar(document_id, config=None, limit=SIMILARITY_CANDIDATES):
    """Other corpus documents that look like the SAME underlying material as
    `document_id`, restricted to its own kafedra (or, for a kafedrasiz/
    "umumiy" document, other kafedrasiz documents only) -- never across
    kafedras, same boundary as manager_scope() enforces for browsing.

    Reuses the real plagiarism-comparison engine (backend/comparison/matching.py's
    compare()), document-to-corpus instead of upload-to-corpus: retrieval
    narrows the corpus down to a handful of FTS candidates the same way
    candidates() does for a live check, then compare() decides the actual
    overlap. Includes PENDING documents too (candidates() itself does not),
    since the scenario this exists for is two teachers' pending submissions
    matching each other before either has been reviewed.

    Returns each match's id/title/coverage_percent plus who uploaded it, so a
    moderator reviewing one submission can see the other teacher(s) involved
    -- never a hard block, just a signal attached to both documents.
    """
    with database(config) as conn:
        doc = conn.execute(
            "SELECT id,title,extracted_text,segments,kafedra_id FROM antiplagiat.corpus_documents WHERE id=%s",
            (document_id,)).fetchone()
        if not doc or doc["extracted_text"] is None:
            return []
        phrases = [p for p in query_windows(tokenize(doc["extracted_text"])) if p.strip()]
        if not phrases:
            return []
        conn.execute(f"SET LOCAL statement_timeout = {RETRIEVAL_TIMEOUT_MS}")
        query_expr = "replace(plainto_tsquery('simple', phrase)::text, ' & ', ' | ')::tsquery"
        ranked = conn.execute(
            f"WITH q AS (SELECT {query_expr} AS query FROM unnest(%s::text[]) AS phrase) "
            "SELECT c.corpus_document_id AS id, sum(ts_rank(c.fts, q.query)) AS total_rank "
            "FROM q JOIN antiplagiat.corpus_chunks c ON c.fts @@ q.query "
            "JOIN antiplagiat.corpus_documents d ON d.id = c.corpus_document_id "
            "AND d.status='active' AND d.id != %s AND d.kafedra_id IS NOT DISTINCT FROM %s "
            "GROUP BY c.corpus_document_id ORDER BY total_rank DESC LIMIT %s",
            (phrases, document_id, doc["kafedra_id"], limit)).fetchall()
        if not ranked:
            return []
        candidate_ids = [r["id"] for r in ranked]
        candidate_rows = conn.execute(
            "SELECT d.id,d.title,d.extracted_text,d.segments,u.username AS uploaded_by_username,"
            "u.full_name AS uploaded_by_full_name FROM antiplagiat.corpus_documents d"
            " LEFT JOIN antiplagiat.users u ON u.id=d.uploaded_by_user_id WHERE d.id = ANY(%s)",
            (candidate_ids,)).fetchall()
    sources = [{"name": r["title"], "text": r["extracted_text"] or "", "segments": r["segments"] or []}
              for r in candidate_rows]
    result = compare({"name": doc["title"], "text": doc["extracted_text"], "segments": doc["segments"] or []},
                     sources)
    similar = [{"id": str(row["id"]), "title": row["title"],
               "coverage_percent": scored["coverage_percent"],
               "uploaded_by_username": row["uploaded_by_username"],
               "uploaded_by_full_name": row["uploaded_by_full_name"]}
              for row, scored in zip(candidate_rows, result["sources"])
              if scored["coverage_percent"] >= DUPLICATE_COVERAGE_THRESHOLD]
    similar.sort(key=lambda s: -s["coverage_percent"])
    return similar


def update_metadata(document_id, metadata, config=None, *, scope_active=False, scope_kafedra_id=None):
    """Edit an already-stored document's metadata fields (roles-phase1 UI
    ask: a corpus manager can fix a typo'd title or wrong doc_type after the
    fact instead of withdrawing and re-uploading). Deliberately narrower than
    add_document()'s fields: content_sha256/extracted_text/segments/kafedra_id/
    fan_id/review_status/visibility never change here, and neither does
    permission_basis -- migration 002's guard_corpus_document() trigger
    enforces permission_basis's immutability at the database level too
    ("Corpus provenance is immutable"), since it is the uploader's legal
    basis for including the document, not ordinary metadata; visibility has
    the same existing database-level guarantee (the runtime role has no
    UPDATE grant on it at all, see test_metadata_only_visibility_is_stored_and_immutable_through_the_app) --
    an author's choice to restrict their document's text display must not be
    reversible after the fact, even by a corpus manager editing other fields.
    kafedra_id especially is also a permission boundary (see add_document()'s
    own docstring) that stays frozen at upload time.

    scope_active/scope_kafedra_id: see manager_scope() -- same restriction
    withdraw()/approve()/reject() already apply.
    """
    problems = []
    if not str(metadata.get("title", "")).strip():
        problems.append("Sarlavha majburiy.")
    if metadata.get("doc_type") not in DOC_TYPES:
        problems.append("Hujjat turi noto‘g‘ri: " + "/".join(DOC_TYPES) + ".")
    year = metadata.get("year")
    if year is not None and not (isinstance(year, int) and 1900 <= year <= 2300):
        problems.append("Yil 1900–2300 oralig‘ida bo‘lishi kerak.")
    for field, limit in (("title", 300), ("author_display", 300), ("source_note", 2000), ("language_hint", 32)):
        if len(str(metadata.get(field, "") or "")) > limit:
            problems.append(f"{field} uzunligi {limit} belgidan oshmasligi kerak.")
    if problems:
        raise CorpusError("corpus_metadata", " ".join(problems), 400)
    try:
        document_id = str(uuid.UUID(str(document_id)))
    except (ValueError, TypeError, AttributeError):
        raise CorpusError("corpus_not_found", "Korpus hujjati topilmadi.", 404) from None
    with database(config) as conn:
        row = conn.execute(
            "UPDATE antiplagiat.corpus_documents SET title=%s,author_display=%s,doc_type=%s,year=%s,"
            "language_hint=%s,source_note=%s,updated_at=now()"
            " WHERE id=%s AND status='active'"
            " AND (NOT %s OR kafedra_id=%s OR kafedra_id IS NULL) RETURNING id,title",
            (str(metadata["title"]).strip(), str(metadata.get("author_display", "") or ""),
             metadata["doc_type"], metadata.get("year"), str(metadata.get("language_hint") or "uz"),
             str(metadata.get("source_note", "") or ""),
             document_id, scope_active, scope_kafedra_id)).fetchone()
    if not row:
        raise CorpusError("corpus_not_found", "Korpus hujjati topilmadi.", 404)
    return {"id": str(row["id"]), "title": row["title"]}


def approve(document_id, config=None, *, scope_active=False, scope_kafedra_id=None):
    """Admit a teacher's pending submission into retrieval. Does not touch
    status/extracted_text: the document was already fully stored, just
    excluded from candidates() by review_status -- approving only flips
    that one gate.

    scope_active/scope_kafedra_id (roles-phase1 Sect.19): see manager_scope()
    -- a kafedra_mudiri can only approve its own kafedra's (or kafedrasiz)
    submissions, the same restriction the moderation queue listing applies.
    """
    try:
        document_id = str(uuid.UUID(str(document_id)))
    except (ValueError, TypeError, AttributeError):
        raise CorpusError("corpus_not_found", "Korpus hujjati topilmadi.", 404) from None
    with database(config) as conn:
        row = conn.execute(
            "UPDATE antiplagiat.corpus_documents SET review_status='approved'"
            " WHERE id=%s AND status='active' AND review_status='pending'"
            " AND (NOT %s OR kafedra_id=%s OR kafedra_id IS NULL) RETURNING id,title",
            (document_id, scope_active, scope_kafedra_id)).fetchone()
    if not row:
        raise CorpusError("corpus_not_found",
                          "Korpus hujjati topilmadi yoki allaqachon ko‘rib chiqilgan.", 404)
    return {"id": str(row["id"]), "title": row["title"], "review_status": "approved"}


def reject(document_id, reason, config=None, *, scope_active=False, scope_kafedra_id=None):
    """Decline a teacher's pending submission. A reason is mandatory and
    recorded; the text is purged the same way withdraw() purges it (reusing
    its exact mechanics -- status becomes "withdrawn" too, so the migration
    002 CHECK invariant and immutability trigger need no change), so no
    rejected document's text survives anywhere.

    scope_active/scope_kafedra_id (roles-phase1 Sect.19): see manager_scope().
    """
    if not str(reason or "").strip():
        raise CorpusError("corpus_metadata", "Rad etish sababi majburiy.", 400)
    try:
        document_id = str(uuid.UUID(str(document_id)))
    except (ValueError, TypeError, AttributeError):
        raise CorpusError("corpus_not_found", "Korpus hujjati topilmadi.", 404) from None
    with database(config) as conn:
        row = conn.execute(
            "UPDATE antiplagiat.corpus_documents SET status='withdrawn',withdrawn_at=now(),"
            "updated_at=now(),extracted_text=NULL,review_status='rejected',rejection_reason=%s"
            " WHERE id=%s AND status='active' AND review_status='pending'"
            " AND (NOT %s OR kafedra_id=%s OR kafedra_id IS NULL) RETURNING id,title",
            (str(reason).strip(), document_id, scope_active, scope_kafedra_id)).fetchone()
        if not row:
            raise CorpusError("corpus_not_found",
                              "Korpus hujjati topilmadi yoki allaqachon ko‘rib chiqilgan.", 404)
        conn.execute("UPDATE antiplagiat.corpus_chunks SET chunk_text='',chunk_text_uz_latin_v3=''"
                     " WHERE corpus_document_id=%s", (document_id,))
    return {"id": str(row["id"]), "title": row["title"], "review_status": "rejected"}


def candidates(tokens, limit=DEFAULT_CANDIDATES, operator="OR", normalization="v2", text=None):
    """Ranked candidate corpus documents. The rank is a retrieval score only.

    operator defaults to "OR" (the running application's only behaviour,
    unchanged). The retrieval evaluation harness is the only caller that
    passes "AND", to A/B plainto_tsquery's native all-terms-required ranking
    against the OR rewrite used in production.

    normalization defaults to "v2" (the running application's only
    behaviour, unchanged): candidate chunks are matched through the
    uz-latin-v2 `fts` column, and `text` is not needed. "v3" is opt-in --
    today only scripts/eval_retrieval.py passes it -- and matches through
    `fts_v3` instead, built from the rule-based stripper in
    backend/comparison/uz_latin_v3.py; it requires `text` (the original
    string `tokens` came from) so query_windows() can recover each token's
    real casing, the same casing the indexed side already sees (see
    query_windows()'s docstring). Either way the match itself is decided
    later by the exact/shingle algorithm on the untouched original text,
    never by this rank.
    """
    if operator not in ("OR", "AND"):
        raise ValueError("operator must be 'OR' or 'AND'")
    if normalization not in NORMALIZATIONS:
        raise ValueError("normalization must be 'v2' or 'v3'")
    limit = max(1, min(int(limit), MAX_CANDIDATES))
    phrases = [p for p in query_windows(tokens, normalization, text) if p.strip()]
    if not phrases:
        return [], limit
    fts_column = "fts" if normalization == "v2" else "fts_v3"
    with database() as conn:
        conn.execute(f"SET LOCAL statement_timeout = {RETRIEVAL_TIMEOUT_MS}")
        # plainto_tsquery joins terms with AND, which would only match a chunk
        # containing the whole window verbatim. Rewriting the already parsed and
        # quoted tsquery to OR keeps the escaping while ranking by overlap, which
        # is what candidate selection needs. The match itself is decided later by
        # the exact/shingle algorithm, never by this rank.
        query_expr = ("plainto_tsquery('simple', phrase)" if operator == "AND" else
                      "replace(plainto_tsquery('simple', phrase)::text, ' & ', ' | ')::tsquery")
        rows = conn.execute(
            f"WITH q AS (SELECT {query_expr} AS query FROM unnest(%s::text[]) AS phrase) "
            "SELECT c.corpus_document_id AS id, "
            f"       sum(ts_rank(c.{fts_column}, q.query)) AS total_rank, "
            "       count(DISTINCT c.id) AS matched_chunks "
            f"FROM q JOIN antiplagiat.corpus_chunks c ON c.{fts_column} @@ q.query "
            "JOIN antiplagiat.corpus_documents d ON d.id = c.corpus_document_id "
            "AND d.status='active' AND d.review_status='approved' "
            "GROUP BY c.corpus_document_id "
            "ORDER BY total_rank DESC, matched_chunks DESC, c.corpus_document_id "
            "LIMIT %s", (phrases, limit)).fetchall()
    return [{"id": str(r["id"]), "retrieval_rank": float(r["total_rank"]),
             "matched_chunks": r["matched_chunks"]} for r in rows], limit


def load_for_comparison(document_id):
    """Shape a stored corpus document like an extracted upload for compare().

    Every id this is ever called with already came from candidates(), which
    already filters to status='active' AND review_status='approved' -- the
    same filter is repeated here as defense in depth, not because any caller
    is known to need it.
    """
    with database() as conn:
        row = conn.execute(
            "SELECT id,title,author_display,doc_type,year,source_note,original_filename,"
            "extracted_text,segments,token_count,char_count,visibility FROM antiplagiat.corpus_documents"
            " WHERE id=%s AND status='active' AND review_status='approved'", (document_id,)).fetchone()
    if not row or row["extracted_text"] is None:
        return None
    return {"name": row["title"], "format": "corpus", "text": row["extracted_text"],
            "segments": row["segments"],
            "corpus": {"id": str(row["id"]), "title": row["title"],
                       "author_display": row["author_display"], "doc_type": row["doc_type"],
                       "year": row["year"], "source_note": row["source_note"],
                       "original_filename": row["original_filename"],
                       "visibility": row["visibility"], "char_count": row["char_count"]}}


def per_document_budget(char_count):
    """Lifetime cap (across all reports) on MATCH TEXT characters a single
    user may be shown for one corpus document.

    Fraction (15%): generous enough that a genuine reviewer can confirm
    several distinct matches against the same source over multiple real
    sessions, while still keeping cumulative exposure to a small share of
    any document long enough for the fraction to matter (see the ceiling).

    Floor (CORPUS_MATCH_CHARS, 1200): without it, a short document's 15%
    could fall below one truncated match's own length, which would make the
    very first, totally fresh query withhold text for a document nobody has
    seen yet -- defeating the feature (redact() guarantees at least one full
    match is shown before any budget is ever spent). The floor also means a
    short document (under ~8000 characters, where 15% < the floor) is
    proportionally MORE exposed than a long one -- an accepted, documented
    residual limitation (docs/decisions.md Sect.2), not something this
    formula tries to close.

    Ceiling (6000 = 5x CORPUS_MATCH_CHARS): without it, a long document (a
    full dissertation can run to hundreds of thousands of characters) would
    let its 15% grow to tens of thousands of characters -- a real
    reconstruction risk, exactly what Sect.2 flagged as open. The ceiling
    caps the maximum ever assembled, from ANY document regardless of size,
    at about five matches' worth: enough to substantiate several distinct
    findings, not enough to rebuild a real paper.
    """
    return int(min(max(char_count * CORPUS_DOCUMENT_BUDGET_FRACTION, CORPUS_DOCUMENT_BUDGET_FLOOR),
                   CORPUS_DOCUMENT_BUDGET_CEILING))


def _already_shown_chars(user_id, document_ids, config=None):
    """Cumulative MATCH TEXT characters already shown to this user, per
    document, from backend/corpus.py's own audit log (migration 007) --
    never from the text itself, which this table does not store.
    """
    if not document_ids:
        return {}
    with database(config) as conn:
        rows = conn.execute(
            "SELECT corpus_document_id, SUM(chars_shown) AS spent FROM antiplagiat.corpus_excerpt_audit"
            " WHERE user_id=%s AND corpus_document_id = ANY(%s) GROUP BY corpus_document_id",
            (user_id, document_ids)).fetchall()
    return {str(r["corpus_document_id"]): r["spent"] for r in rows}


def record_excerpt_disclosures(user_id, report_id, debits, config=None):
    """One audit row per (user, corpus document) actually revealed in this
    report -- chars_shown only, never the excerpt text. Called once, AFTER
    reports.save() has given the report its id (redact() runs before that
    row exists, so it can only hand back what to debit, not write it itself).
    """
    if not debits:
        return
    with database(config) as conn:
        conn.cursor().executemany(
            "INSERT INTO antiplagiat.corpus_excerpt_audit(id,user_id,corpus_document_id,report_id,chars_shown)"
            " VALUES (%s,%s,%s,%s,%s)",
            [(uuid.uuid4(), user_id, document_id, report_id, chars) for document_id, chars in debits.items()])


AUDIT_RETENTION_DAYS = 365


def purge_excerpt_audit(config, older_than_days=AUDIT_RETENTION_DAYS):
    """Deletes audit rows older than the retention window (docs/decisions.md
    Sect.13). A manual CLI operation (backend/manage.py's "audit-cleanup"),
    never a cron job, by the owner's instruction -- so it is run with the
    privileged migration-style account, since the runtime role is deliberately
    append-only on this table (SELECT+INSERT only, no DELETE grant; see
    manage.py's migrate()) and cannot do this itself.
    """
    if not isinstance(older_than_days, int) or older_than_days < 1:
        raise ValueError("older_than_days musbat butun son bo‘lishi kerak.")
    with database(config) as conn:
        rows = conn.execute(
            "DELETE FROM antiplagiat.corpus_excerpt_audit WHERE created_at <= now() - %s::interval"
            " RETURNING id", (f"{older_than_days} days",)).fetchall()
    return len(rows)


def redact(result, user_id=None, config=None):
    """Replace full corpus text with bounded excerpts before the report is saved.

    The checked document keeps its own text; only corpus sources are reduced.
    The report-wide budget (CORPUS_EXCERPT_BUDGET) governs the surrounding
    CONTEXT, which is corpus text the reader has not otherwise seen, within
    this one report. It is unchanged by what follows.

    user_id=None (every existing caller/test that never passed one) keeps
    the exact old behaviour: no database access, no cross-report budget --
    this is deliberately preserved so backend/tests/test_corpus.py's pure,
    no-database redaction tests stay meaningful and unchanged. The real
    production caller (backend/comparison/api.py's with_corpus()) always has
    an authenticated user and passes it, which additionally enforces
    per_document_budget(): the cumulative MATCH TEXT (not context) shown to
    THAT user for THAT corpus document, across every separate report ever
    created -- not just this one. This is what actually closes
    docs/decisions.md Sect.2's gap: today's CORPUS_EXCERPT_BUDGET resets on
    every new /compare call, so nothing stopped many separate requests from
    together reassembling an unbounded share of a document; this one does
    not reset, because it is read from (and added to) the database rather
    than a fresh local variable.

    Matches are walked in order and each one is binary: shown in full (up to
    CORPUS_MATCH_CHARS) or not at all, never partially -- so the budget is
    always spent in whole-match units, and a document's budget floor
    (CORPUS_DOCUMENT_BUDGET_FLOOR == CORPUS_MATCH_CHARS) guarantees the
    FIRST match of the FIRST report against a fresh document always fits,
    however many more matches that same report finds. Once a document's
    budget for this user is spent, later matches for it keep their
    coverage_percent/location/source name -- compare()'s own coverage
    accounting (backend/comparison/matching.py) never looks at any of this
    -- only the text passage itself is withheld, with budget_exhausted_reason
    explaining why.

    Admin/corpus_manager get no special-cased exemption here: the budget
    applies to every role identically through this comparison path. They
    already have a separate, role-gated, unredacted path to the same text
    (corpus_api.py's GET /corpus/documents/{id}, for moderation) -- their
    corpus-management role does not need to ALSO make this reader-facing,
    budget-protected path unlimited.

    metadata_only sources never reach the loop below at all for the budget
    (see `restricted`): they give no excerpt in the first place, so nothing
    is ever spent for them.

    Reopening an already saved report never calls this function again
    (backend/reports.py's get() returns the stored, already-redacted
    snapshot) -- so the budget is only ever spent once, at creation.
    """
    budget = CORPUS_EXCERPT_BUDGET
    corpus_sources = [s for s in result.get("sources", []) if s.get("corpus")]
    budgetable_ids = [s["corpus"]["id"] for s in corpus_sources
                      if s["corpus"].get("visibility") != "metadata_only" and s["corpus"].get("char_count") is not None]
    spent = _already_shown_chars(user_id, budgetable_ids, config) if user_id is not None else {}
    debits = {}
    for source in corpus_sources:
        text = source.pop("text", "")
        source.pop("segments", None)
        source["text_withheld"] = True
        restricted = source["corpus"].get("visibility") == "metadata_only"
        if restricted:
            source["restricted"] = True
            source["restriction_reason"] = RESTRICTED_REASON
        document_id = source["corpus"]["id"]
        char_count = source["corpus"].get("char_count")
        remaining = None
        if not restricted and user_id is not None and char_count is not None:
            remaining = per_document_budget(char_count) - spent.get(document_id, 0)
        for match in source.get("matches", []):
            side = match["source"]
            if restricted:
                # No fragment of corpus text reaches the reader at all, not even
                # the matched passage itself -- only that a match exists and how
                # it counted toward coverage_percent (computed upstream in
                # matching.py, untouched here).
                side.pop("text", None)
                continue
            truncated = len(side["text"]) > CORPUS_MATCH_CHARS
            match_text = side["text"][:CORPUS_MATCH_CHARS] if truncated else side["text"]
            if remaining is not None and len(match_text) > remaining:
                side.pop("text", None)
                side["budget_exhausted"] = True
                side["budget_exhausted_reason"] = BUDGET_EXHAUSTED_REASON
                continue
            if remaining is not None:
                remaining -= len(match_text)
                debits[document_id] = debits.get(document_id, 0) + len(match_text)
            start, end = side["start"], side["end"]
            flat_room = max(0, min(CORPUS_CONTEXT_CHARS, budget // 2))
            # Independently cap each side by a fraction of what that side
            # actually has available outside the match.
            room_before = min(flat_room, int(start * CORPUS_CONTEXT_FRACTION))
            room_after = min(flat_room, int((len(text) - end) * CORPUS_CONTEXT_FRACTION))
            before = text[max(0, start - room_before):start]
            after = text[end:end + room_after]
            budget = max(0, budget - len(before) - len(after))
            side["text"] = match_text
            side["match_truncated"] = truncated
            side["excerpt"] = {"before": before, "after": after}
    result["excerpt_policy"] = {
        "context_chars": CORPUS_CONTEXT_CHARS, "match_chars": CORPUS_MATCH_CHARS,
        "report_context_budget_chars": CORPUS_EXCERPT_BUDGET,
        "document_budget_fraction": CORPUS_DOCUMENT_BUDGET_FRACTION,
        "document_budget_floor_chars": CORPUS_DOCUMENT_BUDGET_FLOOR,
        "document_budget_ceiling_chars": CORPUS_DOCUMENT_BUDGET_CEILING,
        "note": "Korpus manbasidan faqat mos parcha va cheklangan kontekst ko‘rsatiladi; "
                "to‘liq korpus matni berilmaydi. Har bir korpus hujjati bo‘yicha "
                "ko‘rsatilgan matn umumiy hajmi foydalanuvchi uchun cheklangan.",
    }
    if user_id is not None:
        result["_excerpt_debits"] = debits
    return result
