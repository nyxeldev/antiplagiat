"""Admin-only corpus administration endpoints.

Uploads are streamed to a temporary file and parsed by the sandboxed worker, the
same way personal comparisons are. Nothing here reads a personal report.
"""
import asyncio
import json
import tempfile
import threading
import unicodedata
from pathlib import Path

from fastapi import APIRouter, Request
from fastapi.responses import JSONResponse
from python_multipart import MultipartParser
from python_multipart.multipart import parse_options_header
from starlette.concurrency import run_in_threadpool
from starlette.requests import ClientDisconnect

from backend import auth, corpus, manage, ocr, rate_limit, subjects
from backend.comparison.policy import ComparisonError, MAX_FILE_BYTES, OCR_CONCURRENCY, UPLOAD_SECONDS
from backend.comparison.runner import run_worker
from backend.persistence import ServiceError

router = APIRouter()
HEADERS = {"Cache-Control": "no-store"}
gate = threading.Lock()  # One corpus ingest at a time; the worker is single use.
MAX_CORPUS_BODY_BYTES = MAX_FILE_BYTES + 64 * 1024
TEXT_FIELDS = ("title", "author_display", "doc_type", "year", "language_hint",
               "source_note", "permission_basis", "visibility", "kafedra_id", "fan_id",
               "ocr_requested")


class CorpusUpload:
    """One file plus small text fields, bounded while streaming."""

    def __init__(self, folder, content_type):
        mime, options = parse_options_header(content_type)
        boundary = options.get(b"boundary", b"")
        if mime != b"multipart/form-data" or not 1 <= len(boundary) <= 200:
            raise ComparisonError("upload_format", "multipart/form-data yuklash formati kerak.", 400)
        self.folder, self.fields, self.stream = folder, {}, None
        self.body_size = self.file_size = 0
        self.name = self.role = None
        self.finished = False
        callbacks = {"on_" + n: getattr(self, n) for n in (
            "part_begin", "header_field", "header_value", "header_end", "headers_finished",
            "part_data", "part_end", "end")}
        self.parser = MultipartParser(boundary, callbacks)

    def part_begin(self):
        self.headers, self.field, self.value = {}, bytearray(), bytearray()
        self.header_size, self.file_size = 0, 0
        self.role, self.text = None, bytearray()

    def header_field(self, data, start, end):
        self.header_size += end - start
        if self.header_size > 8192:
            raise ComparisonError("headers_limit", "Fayl sarlavhasi juda uzun.", 400)
        self.field.extend(data[start:end])

    def header_value(self, data, start, end):
        self.header_size += end - start
        if self.header_size > 8192:
            raise ComparisonError("headers_limit", "Fayl sarlavhasi juda uzun.", 400)
        self.value.extend(data[start:end])

    def header_end(self):
        field = bytes(self.field).lower()
        if field in self.headers:
            raise ComparisonError("upload_format", "Takrorlangan fayl sarlavhasi.", 400)
        self.headers[field] = bytes(self.value)
        self.field.clear()
        self.value.clear()

    def headers_finished(self):
        disposition, options = parse_options_header(self.headers.get(b"content-disposition", b""))
        role = options.get(b"name", b"").decode("ascii", errors="replace")
        if disposition != b"form-data":
            raise ComparisonError("upload_format", "form-data maydonlari kerak.", 400)
        if role == "file":
            if self.stream is not None or b"filename" not in options:
                raise ComparisonError("upload_format", "Bitta fayl maydoni kerak.", 400)
            raw = options[b"filename"].decode("utf-8", errors="replace")
            name = raw.replace("\\", "/").rsplit("/", 1)[-1]
            name = "".join(c for c in name if not unicodedata.category(c).startswith("C"))
            if not name or len(name) > 200:
                raise ComparisonError("filename", "Fayl nomi bo‘sh yoki juda uzun.", 400)
            if Path(name).suffix.lower() not in (".txt", ".pdf", ".docx", ".pptx"):
                raise ComparisonError("unsupported", "Faqat TXT, DOCX, PPTX va PDF qabul qilinadi.", 415, name)
            self.name = name
            self.stream = (self.folder / "corpus-upload").open("xb")
            self.role = "file"
        elif role in TEXT_FIELDS:
            self.role = role
        else:
            raise ComparisonError("upload_format", "Noma’lum maydon yuborildi.", 400)

    def part_data(self, data, start, end):
        if self.role == "file":
            self.file_size += end - start
            if self.file_size > MAX_FILE_BYTES:
                raise ComparisonError("file_limit", "Bitta fayl 100 MiB dan oshmasligi kerak.", 413)
            self.stream.write(data[start:end])
        elif self.role:
            self.text.extend(data[start:end])
            if len(self.text) > 4096:
                raise ComparisonError("corpus_metadata", "Metama’lumot maydoni juda uzun.", 400)

    def part_end(self):
        if self.role == "file":
            self.close()
        elif self.role:
            self.fields[self.role] = bytes(self.text).decode("utf-8", errors="replace")

    def end(self):
        self.finished = True

    def write(self, data):
        self.body_size += len(data)
        if self.body_size > MAX_CORPUS_BODY_BYTES:
            raise ComparisonError("total_limit", "Yuklash hajmi chegaradan oshdi.", 413)
        self.parser.write(data)

    def finish(self):
        self.parser.finalize()
        if not self.finished or self.stream is not None or not self.name:
            raise ComparisonError("incomplete_upload", "Fayl yuklash to‘liq tugamadi.", 400)
        year = self.fields.get("year", "").strip()
        metadata = {k: self.fields.get(k, "") for k in TEXT_FIELDS if k not in ("year", "ocr_requested")}
        metadata["original_filename"] = self.name
        self.ocr_requested = self.fields.get("ocr_requested", "").strip().lower() in ("1", "true", "on")
        if year:
            if not year.isdecimal() or len(year) > 4:
                raise ComparisonError("corpus_metadata", "Yil butun son bo‘lishi kerak.", 400)
            metadata["year"] = int(year)
        else:
            metadata["year"] = None
        return metadata

    def close(self):
        if self.stream is not None:
            self.stream.close()
            self.stream = None


def ingest(folder, name, metadata, uploaded_by, review_status="approved", kafedra_id=None, fan_id=None,
           ocr_requested=False):
    """Parse in the sandboxed worker, then store the extracted text.

    When ocr_requested and the PDF has scanned pages, the worker returns
    pending_ocr_pages instead of failing -- the actual Vision API call
    happens here, in the main process, since the worker is deliberately
    stripped of all credentials (see backend/comparison/runner.py).
    """
    extracted = run_worker(folder, {
        "mode": "extract", "items": [{"path": "corpus-upload", "name": name}], "ocr_requested": ocr_requested})
    document = extracted["documents"][0]
    if "pending_ocr_pages" in document:
        import asyncio
        from backend.comparison.extract import assemble_pdf_pages
        resolved = asyncio.run(ocr.ocr_pages(document["pending_ocr_pages"], OCR_CONCURRENCY))
        page_texts = list(document["page_texts"])
        for page, text in resolved.items():
            page_texts[page] = text
        document = assemble_pdf_pages(page_texts, name)
    raw = (folder / "corpus-upload").read_bytes()
    stored = corpus.add_document(metadata, document, uploaded_by, raw, review_status=review_status,
                                 kafedra_id=kafedra_id, fan_id=fan_id)
    # Near-duplicate signal (not a hard block -- see corpus.find_similar's own
    # docstring): surfaced immediately in the upload response, so whichever
    # teacher submits second sees it right away, not only once a moderator
    # later opens the document.
    stored["similar_documents"] = corpus.find_similar(stored["id"])
    return stored


async def _accept_upload(request, uploaded_by, review_status, status_label, resolve_kafedra_id, resolve_fan_id):
    """Shared by the admin/corpus_manager direct-add path and the teacher
    submission path below -- identical streaming, parsing and error
    handling; only who is storing it and what review_status/status label
    the result gets differ.

    resolve_kafedra_id(metadata) -> kafedra_id / resolve_fan_id(metadata) ->
    fan_id: called only after the multipart body is fully parsed, since a
    client-supplied kafedra_id/fan_id (if any) only exists once metadata
    does. See corpus.resolve_upload_kafedra_id/resolve_upload_fan_id for how
    each caller below decides whether to honor it.
    """
    if not gate.acquire(blocking=False):
        return JSONResponse(ComparisonError("busy", "Boshqa korpus yuklash davom etmoqda.", 429).payload(), 429, headers=HEADERS)
    try:
        length = request.headers.get("content-length")
        if length and (not length.isdecimal() or int(length) > MAX_CORPUS_BODY_BYTES):
            raise ComparisonError("total_limit", "Yuklash hajmi chegaradan oshdi.", 413)
        with tempfile.TemporaryDirectory(prefix="antiplagiat-corpus-") as directory:
            folder = Path(directory)
            upload = CorpusUpload(folder, request.headers.get("content-type", ""))
            try:
                async with asyncio.timeout(UPLOAD_SECONDS):
                    async for chunk in request.stream():
                        upload.write(chunk)
                metadata = upload.finish()
            except (ComparisonError, ServiceError, TimeoutError, ClientDisconnect):
                raise
            except Exception:
                raise ComparisonError("upload_format", "Yuklash formati buzilgan.", 400) from None
            finally:
                upload.close()
            kafedra_id = resolve_kafedra_id(metadata)
            metadata.pop("kafedra_id", None)
            fan_id = resolve_fan_id(metadata)
            metadata.pop("fan_id", None)
            stored = await run_in_threadpool(ingest, folder, upload.name, metadata, uploaded_by, review_status, kafedra_id, fan_id,
                                             upload.ocr_requested)
        return JSONResponse({"status": status_label, **stored}, headers=HEADERS)
    except (ServiceError, ComparisonError) as error:
        if isinstance(error, ServiceError):
            raise
        return JSONResponse(error.payload(), error.status, headers=HEADERS)
    except (TimeoutError, ClientDisconnect):
        return JSONResponse(ComparisonError("upload_interrupted", "Yuklash uzildi yoki vaqt chegarasidan oshdi.", 408).payload(), 408, headers=HEADERS)
    except Exception:
        return JSONResponse(ComparisonError("server_error", "Korpusga qo‘shib bo‘lmadi.", 500).payload(), 500, headers=HEADERS)
    finally:
        gate.release()


@router.post("/corpus/documents")
async def add(request: Request):
    manager = await run_in_threadpool(auth.require_corpus_manager, request)
    await run_in_threadpool(rate_limit.enforce, manager["id"], "corpus")
    return await _accept_upload(request, manager["id"], "approved", "added",
                                lambda metadata: corpus.resolve_upload_kafedra_id(manager, metadata.get("kafedra_id")),
                                lambda metadata: corpus.resolve_upload_fan_id(metadata.get("fan_id")))


@router.post("/corpus/submissions")
async def submit(request: Request):
    """A teacher's own upload: stored immediately, like the admin path. By
    default excluded from retrieval (review_status="pending") until a
    corpus_manager/admin approves it below -- but a corpus manager can mark
    a specific, trusted "ustoz" account's submissions auto_approve_submissions
    (migration 014, see /users/{id}/corpus-submission-access), in which case
    it is admitted immediately, the same as a direct admin add.
    """
    teacher = await run_in_threadpool(auth.require_teacher, request)
    await run_in_threadpool(rate_limit.enforce, teacher["id"], "corpus")
    direct = teacher.get("role") == auth.TEACHER_SUBMISSION_ROLE and bool(teacher.get("auto_approve_submissions"))
    review_status, status_label = ("approved", "added") if direct else ("pending", "pending")
    return await _accept_upload(request, teacher["id"], review_status, status_label, lambda metadata: teacher.get("kafedra_id"),
                                lambda metadata: corpus.resolve_upload_fan_id(metadata.get("fan_id")))


@router.get("/corpus/submissions")
def my_submissions(request: Request, page: int = 1):
    """A teacher sees every status of their own submissions (pending,
    approved, rejected, withdrawn) and never another teacher's.
    """
    teacher = auth.require_teacher(request)
    rate_limit.enforce(teacher["id"], "corpus")
    return JSONResponse(corpus.list_documents(page, "all", uploaded_by=teacher["id"]), headers=HEADERS)


@router.post("/corpus/submissions/{document_id}/cancel")
def cancel_submission(request: Request, document_id: str):
    """A teacher cancelling their own still-pending submission -- roles-phase1
    Sect.22. Once a manager has approved/rejected it, this 404s the same as a
    missing id (use withdraw()/reject() through the moderation queue instead).
    """
    teacher = auth.require_teacher(request)
    rate_limit.enforce(teacher["id"], "corpus")
    return JSONResponse(corpus.withdraw(document_id, scope_owner=teacher["id"], scope_pending_only=True),
                        headers=HEADERS)


@router.get("/corpus/fan")
def list_fan(request: Request):
    """Fan (subject) tanlash ro'yxati -- kafedra'dan farqli, bu doiraviy
    ruxsat emas (xavfsizlik chegarasi emas), shuning uchun require_admin
    o'rniga eng keng, xavfsiz tekshiruv -- require_user -- bilan ochiq:
    har qanday autentifikatsiyalangan foydalanuvchi (ustoz ham) hujjatini
    belgilash uchun shu ro'yxatni ko'ra oladi.
    """
    user = auth.require_user(request)
    rate_limit.enforce(user["id"], "corpus")
    rows = subjects.listing(None)
    return JSONResponse({"items": [{"id": str(row["id"]), "qisqa_kodi": row["qisqa_kodi"],
                                    "nomi": {"uz": row["nomi"], "ru": row["nomi_ru"],
                                             "en": row["nomi_en"], "ar": row["nomi_ar"]}}
                                   for row in rows]}, headers=HEADERS)


@router.get("/corpus/documents")
def listing(request: Request, page: int = 1, status: str = "active", review_status: str | None = None,
           kafedra_id: str | None = None, fan_id: str | None = None, q: str | None = None):
    manager = auth.require_corpus_manager(request)
    rate_limit.enforce(manager["id"], "corpus")
    # Withdrawn documents are only ever browsable by super_admin -- admin and
    # kafedra_mudiri can still withdraw() an active document (see below), they
    # just can't list/review what's already been withdrawn afterwards.
    if status != "active" and manager.get("role") != "super_admin":
        status = "active"
    return JSONResponse(corpus.list_documents(page, status, review_status=review_status, q=q, fan_id=fan_id,
                                              **corpus.manager_scope(manager, kafedra_id)), headers=HEADERS)


@router.get("/corpus/documents/{document_id}")
def detail(request: Request, document_id: str):
    manager = auth.require_corpus_manager(request)
    rate_limit.enforce(manager["id"], "corpus")
    document = corpus.get_document(document_id, **corpus.manager_scope(manager))
    # Same restriction as listing() above, applied to a direct-by-id lookup --
    # a 404, not 403, so a withdrawn id never reveals that it once existed.
    if document["status"] == "withdrawn" and manager.get("role") != "super_admin":
        raise corpus.CorpusError("corpus_not_found", "Korpus hujjati topilmadi.", 404)
    document["similar_documents"] = corpus.find_similar(document_id)
    return JSONResponse(document, headers=HEADERS)


@router.post("/corpus/documents/{document_id}")
async def update(request: Request, document_id: str):
    """Edit an already-stored document's metadata -- see corpus.update_metadata's
    own docstring for which fields; content/kafedra/fan/review_status/
    permission_basis never change here. Body is JSON, not multipart -- no
    file involved.
    """
    manager = await run_in_threadpool(auth.require_corpus_manager, request)
    await run_in_threadpool(rate_limit.enforce, manager["id"], "corpus")
    body = bytearray()
    try:
        async with asyncio.timeout(10):
            async for chunk in request.stream():
                if len(body) + len(chunk) > 8192:
                    raise corpus.CorpusError("corpus_metadata", "So‘rov tanasi juda uzun.", 400)
                body.extend(chunk)
    except TimeoutError:
        raise corpus.CorpusError("upload_interrupted", "So‘rov vaqti tugadi.", 408) from None
    try:
        payload = json.loads(body)
        if not isinstance(payload, dict):
            raise ValueError
    except (ValueError, AttributeError, UnicodeError):
        raise corpus.CorpusError("corpus_metadata", "So‘rov tanasi JSON bo‘lishi kerak.", 400) from None
    metadata = {k: payload.get(k) for k in
               ("title", "author_display", "doc_type", "year", "language_hint", "source_note")}
    return JSONResponse(await run_in_threadpool(corpus.update_metadata, document_id, metadata,
                                                **corpus.manager_scope(manager)), headers=HEADERS)


@router.post("/corpus/documents/{document_id}/withdraw")
def withdraw(request: Request, document_id: str):
    manager = auth.require_corpus_manager(request)
    rate_limit.enforce(manager["id"], "corpus")
    return JSONResponse(corpus.withdraw(document_id, **corpus.manager_scope(manager)), headers=HEADERS)


@router.post("/corpus/documents/{document_id}/approve")
def approve(request: Request, document_id: str):
    manager = auth.require_corpus_manager(request)
    rate_limit.enforce(manager["id"], "corpus")
    return JSONResponse(corpus.approve(document_id, **corpus.manager_scope(manager)), headers=HEADERS)


@router.get("/corpus/teachers")
async def list_teachers(request: Request, q: str = "", page: int = 1):
    """"ustoz" accounts a corpus manager can grant/toggle corpus-submission
    access for, via set_submission_access below -- kafedra_mudiri scoped to
    its OWN kafedra (same boundary set_submission_access itself enforces),
    admin/super_admin unrestricted. Unlike /admin/users, this is reachable by
    kafedra_mudiri too, which has no access to the admin panel at all.
    """
    manager = await run_in_threadpool(auth.require_corpus_manager, request)
    await run_in_threadpool(rate_limit.enforce, manager["id"], "corpus")
    if manager.get("role") == "kafedra_mudiri":
        kafedra_id = manager.get("kafedra_id")
        if kafedra_id is None:
            # An unassigned kafedra_mudiri has no "own kafedra" to scope to --
            # same safe-deny posture as set_submission_access below (never
            # fall through to manage.search_users' kafedra_id=None, which
            # means UNRESTRICTED there, not "no kafedra").
            return JSONResponse({"has_next": False, "items": []}, headers=HEADERS)
    else:
        kafedra_id = None
    result = await run_in_threadpool(manage.search_users, None, q, role="ustoz", kafedra_id=kafedra_id, page=page)
    return JSONResponse(result, headers=HEADERS)


@router.post("/users/{user_id}/corpus-submission-access")
async def set_submission_access(request: Request, user_id: str):
    """Grant/revoke an "ustoz"-role account's right to submit to the corpus
    moderation queue (backend/auth.py's can_submit_to_corpus flag, see
    docs/decisions.md §12), and separately whether that teacher's submission
    is admitted directly or still needs review (auto_approve_submissions,
    migration 014). Body: {"enabled": true|false, "direct": true|false}
    ("direct" optional, defaults to false).

    require_corpus_manager (not require_admin): a kafedra_mudiri can now set
    this too, scoped to its OWN kafedra's teachers (auth.set_corpus_submission_access's
    actor_kafedra_id) -- admin/super_admin stay unrestricted.
    """
    manager = await run_in_threadpool(auth.require_corpus_manager, request)
    await run_in_threadpool(rate_limit.enforce, manager["id"], "corpus")
    body = bytearray()
    try:
        async with asyncio.timeout(10):
            async for chunk in request.stream():
                if len(body) + len(chunk) > 4096:
                    raise corpus.CorpusError("corpus_metadata", "So‘rov tanasi juda uzun.", 400)
                body.extend(chunk)
    except TimeoutError:
        raise corpus.CorpusError("upload_interrupted", "So‘rov vaqti tugadi.", 408) from None
    try:
        payload = json.loads(body)
        enabled = payload.get("enabled")
        direct = payload.get("direct", False)
    except (ValueError, AttributeError, UnicodeError):
        enabled = direct = None
    if not isinstance(enabled, bool) or not isinstance(direct, bool):
        raise corpus.CorpusError("corpus_metadata", "'enabled'/'direct' maydonlari true/false bo‘lishi kerak.", 400)
    restricted = manager.get("role") == "kafedra_mudiri"
    actor_kafedra_id = manager.get("kafedra_id") if restricted else None
    return JSONResponse(auth.set_corpus_submission_access(
        user_id, enabled, direct, manager["id"], actor_kafedra_id, restricted=restricted), headers=HEADERS)


@router.post("/corpus/documents/{document_id}/reject")
async def reject(request: Request, document_id: str):
    manager = await run_in_threadpool(auth.require_corpus_manager, request)
    await run_in_threadpool(rate_limit.enforce, manager["id"], "corpus")
    body = bytearray()
    try:
        async with asyncio.timeout(10):
            async for chunk in request.stream():
                if len(body) + len(chunk) > 4096:
                    raise corpus.CorpusError("corpus_metadata", "So‘rov tanasi juda uzun.", 400)
                body.extend(chunk)
    except TimeoutError:
        raise corpus.CorpusError("upload_interrupted", "So‘rov vaqti tugadi.", 408) from None
    try:
        reason = json.loads(body).get("reason") if body else None
    except (ValueError, AttributeError, UnicodeError):
        reason = None
    return JSONResponse(corpus.reject(document_id, reason, **corpus.manager_scope(manager)), headers=HEADERS)
