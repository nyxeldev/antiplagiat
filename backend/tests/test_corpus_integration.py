"""Corpus integration against a real, owned, disposable PostgreSQL cluster.

Never touches an existing database. All documents are synthetic.
"""
import asyncio
import json
import secrets
import tempfile
import unittest
import uuid
from pathlib import Path
from unittest.mock import patch

from starlette.requests import Request

from backend import corpus, corpus_api, departments, manage, persistence, rate_limit, reports, subjects
from backend.comparison import api
from backend.tests.fixtures import docx, multipart, pdf
from backend.tests.postgres_fixture import isolated_postgres, runtime_environment

UZ = ("Ilmiy tadqiqot ishida matn oxshashligini aniqlash usullari batafsil tahlil qilinadi "
      "va olingan natijalar jadval korinishida keltiriladi hamda xulosalar asoslanadi")
RU = ("Nauchnaya rabota soderzhit analiz metodov opredeleniya shodstva teksta "
      "i rezultaty predstavleny v tablice s obosnovaniem vyvodov avtora")
EN = ("This research paper analyses lexical similarity detection methods and reports "
      "the measured outcomes in a table together with the reasoning behind each conclusion")
UNRELATED = ("Bogda olma anor va uzum pishdi dehqonlar hosilni yigib omborga joyladi "
             "ertalab yomgir yogdi va havo salqin boldi deb aytishdi qishloqda")


def corpus_metadata(title, **extra):
    return {"title": title, "author_display": "Sinov Muallif", "doc_type": "bmi", "year": 2024,
            "language_hint": "uz", "source_note": "sintetik", "original_filename": title + ".txt",
            "permission_basis": "Sintetik sinov uchun akademiya ruxsati", **extra}


def extracted(text, name):
    return {"name": name, "format": "txt", "text": text,
            "segments": [{"kind": "paragraph", "number": 1, "start": 0, "end": len(text)}]}


CLUSTER = {}


def setUpModule():
    """One owned disposable cluster for the whole module."""
    CLUSTER["handle"] = isolated_postgres()
    CLUSTER["admin"], CLUSTER["runtime"] = CLUSTER["handle"].__enter__()
    manage.migrate(CLUSTER["admin"])
    CLUSTER["admin_id"] = manage.create_user(CLUSTER["admin"], "corpus.admin",
                                             secrets.token_urlsafe(24), role="admin")
    CLUSTER["user_id"] = manage.create_user(CLUSTER["admin"], "corpus.reader",
                                            secrets.token_urlsafe(24))
    CLUSTER["manager_id"] = manage.create_user(CLUSTER["admin"], "corpus.manager",
                                               secrets.token_urlsafe(24), role="kafedra_mudiri")
    # Old "reviewer" role mapped to "ustoz" by migration 008, but as a plain
    # account it never had corpus access or flag eligibility either way --
    # "talaba" is the exact functional equivalent for this suite's purposes
    # (a role never eligible for the can_submit_to_corpus flag at all).
    CLUSTER["reviewer_id"] = manage.create_user(CLUSTER["admin"], "corpus.reviewer",
                                                secrets.token_urlsafe(24), role="talaba")


def tearDownModule():
    CLUSTER["handle"].__exit__(None, None, None)


class CorpusFixture:
    """Shared helpers; not a TestCase so suites do not re-run each other's tests."""

    def setUp(self):
        self.admin = CLUSTER["admin"]
        self.runtime = CLUSTER["runtime"]
        self.admin_id = CLUSTER["admin_id"]
        self.user_id = CLUSTER["user_id"]
        self.manager_id = CLUSTER["manager_id"]
        self.reviewer_id = CLUSTER["reviewer_id"]
        self.environment = runtime_environment(self.runtime)
        self.environment.__enter__()
        self.addCleanup(self.environment.__exit__, None, None, None)

    def unique(self, text):
        # Distinct content per test; the digest uniqueness rule is tested on purpose.
        return f"{text} sinovbelgisi{uuid.uuid4().hex[:10]}"

    def add(self, text, title, raw=None, visibility=None, kafedra_id=None, fan_id=None):
        metadata = corpus_metadata(title, **({"visibility": visibility} if visibility else {}))
        return corpus.add_document(metadata, extracted(text, title),
                                   self.admin_id, raw if raw is not None else text.encode(),
                                   review_status="approved", kafedra_id=kafedra_id, fan_id=fan_id)


class CorpusDatabaseTests(CorpusFixture, unittest.TestCase):

    def test_add_builds_chunks_and_a_searchable_index(self):
        text = self.unique(UZ)
        stored = self.add(text, "uz-" + uuid.uuid4().hex[:8])
        self.assertGreaterEqual(stored["chunk_count"], 1)
        with persistence.database(self.admin) as conn:
            row = conn.execute("SELECT char_count, token_count, extraction_policy, status, segments"
                               " FROM antiplagiat.corpus_documents WHERE id=%s", (stored["id"],)).fetchone()
            chunks = conn.execute("SELECT chunk_text, char_start, char_end, fts IS NOT NULL AS indexed"
                                  " FROM antiplagiat.corpus_chunks WHERE corpus_document_id=%s"
                                  " ORDER BY chunk_index", (stored["id"],)).fetchall()
        self.assertEqual(row["char_count"], len(text))
        self.assertEqual(row["extraction_policy"], "uz-latin-v2")
        self.assertEqual(row["status"], "active")
        self.assertEqual(len(chunks), stored["chunk_count"])
        for chunk in chunks:
            self.assertTrue(chunk["indexed"])
            self.assertEqual(text[chunk["char_start"]:chunk["char_end"]], chunk["chunk_text"])

    def test_visibility_defaults_to_excerpt_and_rejects_unknown_values(self):
        text = self.unique(UZ)
        stored = self.add(text, "vis-default-" + uuid.uuid4().hex[:8])
        with persistence.database(self.admin) as conn:
            row = conn.execute("SELECT visibility FROM antiplagiat.corpus_documents WHERE id=%s",
                               (stored["id"],)).fetchone()
        self.assertEqual(row["visibility"], "excerpt")
        with self.assertRaises(corpus.CorpusError) as raised:
            corpus.add_document(corpus_metadata("vis-bad", visibility="public"),
                                extracted(self.unique(UZ), "vis-bad"), self.admin_id, b"x")
        self.assertEqual(raised.exception.code, "corpus_metadata")

    def test_metadata_only_visibility_is_stored_and_immutable_through_the_app(self):
        text = self.unique(UZ)
        stored = self.add(text, "vis-meta-" + uuid.uuid4().hex[:8], visibility="metadata_only")
        with persistence.database(self.admin) as conn:
            row = conn.execute("SELECT visibility FROM antiplagiat.corpus_documents WHERE id=%s",
                               (stored["id"],)).fetchone()
        self.assertEqual(row["visibility"], "metadata_only")
        # The runtime role has no UPDATE grant on this column at all (see
        # backend/manage.py's migrate()), so the app can never flip it post-ingest.
        with self.assertRaises(persistence.ServiceError):
            with persistence.database(self.runtime) as conn:
                conn.execute("UPDATE antiplagiat.corpus_documents SET visibility='excerpt' WHERE id=%s",
                             (stored["id"],))

    def test_v3_column_is_populated_without_changing_original_text_or_offsets(self):
        """uz-latin-v3 stays retrieval-only: proven, not claimed.

        extracted_text, segments and every chunk's (char_start, char_end,
        chunk_text) slice of the original text must come out byte-identical
        to the v2-only behaviour already covered by
        test_add_builds_chunks_and_a_searchable_index. The new
        chunk_text_uz_latin_v3 column is additional, and for a text with
        real Uzbek suffixes it must actually differ from chunk_text in at
        least one chunk -- otherwise this test would pass even if v3 were
        never wired up.
        """
        text = self.unique(UZ)
        stored = self.add(text, "v3col-" + uuid.uuid4().hex[:8])
        with persistence.database(self.admin) as conn:
            doc = conn.execute("SELECT extracted_text, segments FROM antiplagiat.corpus_documents"
                               " WHERE id=%s", (stored["id"],)).fetchone()
            chunks = conn.execute(
                "SELECT chunk_text, chunk_text_uz_latin_v3, char_start, char_end, "
                "fts_v3 IS NOT NULL AS v3_indexed FROM antiplagiat.corpus_chunks"
                " WHERE corpus_document_id=%s ORDER BY chunk_index", (stored["id"],)).fetchall()
        self.assertEqual(doc["extracted_text"], text)
        for chunk in chunks:
            self.assertEqual(text[chunk["char_start"]:chunk["char_end"]], chunk["chunk_text"])
            self.assertTrue(chunk["v3_indexed"])
            self.assertIsNotNone(chunk["chunk_text_uz_latin_v3"])
        self.assertTrue(any(c["chunk_text_uz_latin_v3"] != c["chunk_text"] for c in chunks),
                        "v3 stemming never fired on a text with ordinary Uzbek suffixes")

    def test_v3_retrieval_never_changes_what_the_comparison_highlights(self):
        """Whichever normalization retrieval used, the highlighted span is
        decided only by matching.compare() on the untouched original text.
        """
        from backend.comparison.matching import compare, tokenize
        source_text = self.unique(UZ)
        stored = self.add(source_text, "v3cmp-" + uuid.uuid4().hex[:8])
        query_text = source_text  # verbatim query: both normalizations must find it
        qtokens = tokenize(query_text)
        spans_by_normalization = {}
        for normalization in ("v2", "v3"):
            found, _ = corpus.candidates(qtokens, normalization=normalization, text=query_text)
            self.assertIn(stored["id"], [c["id"] for c in found])
            loaded = corpus.load_for_comparison(stored["id"])
            result = compare(extracted(query_text, "q.txt"), [loaded])
            spans_by_normalization[normalization] = [
                (m["document"]["start"], m["document"]["end"], m["document"]["text"])
                for m in result["sources"][0]["matches"]]
        self.assertEqual(spans_by_normalization["v2"], spans_by_normalization["v3"])
        self.assertTrue(spans_by_normalization["v2"])  # the test is vacuous if nothing matched

    def test_duplicate_content_is_refused_until_the_first_copy_is_withdrawn(self):
        raw = (UZ + " takroriy").encode()
        first = self.add(UZ + " takroriy", "dup-a", raw)
        with self.assertRaises(corpus.CorpusError) as raised:
            self.add(UZ + " takroriy", "dup-b", raw)
        self.assertEqual((raised.exception.status, raised.exception.code), (409, "corpus_duplicate"))
        corpus.withdraw(first["id"])
        again = self.add(UZ + " takroriy", "dup-c", raw)
        self.assertNotEqual(again["id"], first["id"])

    def test_withdraw_purges_text_and_removes_the_document_from_retrieval(self):
        from backend.comparison.matching import tokenize
        text = self.unique(RU)
        stored = self.add(text, "ru-" + uuid.uuid4().hex[:8])
        tokens = tokenize(text)
        found, _ = corpus.candidates(tokens)
        self.assertIn(stored["id"], [c["id"] for c in found])
        corpus.withdraw(stored["id"])
        found_after, _ = corpus.candidates(tokens)
        self.assertNotIn(stored["id"], [c["id"] for c in found_after])
        self.assertIsNone(corpus.load_for_comparison(stored["id"]))
        with persistence.database(self.admin) as conn:
            row = conn.execute("SELECT extracted_text, status, withdrawn_at FROM antiplagiat.corpus_documents"
                               " WHERE id=%s", (stored["id"],)).fetchone()
            texts = conn.execute("SELECT DISTINCT chunk_text, chunk_text_uz_latin_v3"
                                 " FROM antiplagiat.corpus_chunks WHERE corpus_document_id=%s",
                                 (stored["id"],)).fetchall()
        self.assertIsNone(row["extracted_text"])
        self.assertEqual(row["status"], "withdrawn")
        self.assertIsNotNone(row["withdrawn_at"])
        self.assertEqual([t["chunk_text"] for t in texts], [""])
        self.assertEqual([t["chunk_text_uz_latin_v3"] for t in texts], [""])
        found_v3_after, _ = corpus.candidates(tokens, normalization="v3", text=text)
        self.assertNotIn(stored["id"], [c["id"] for c in found_v3_after])
        with self.assertRaises(corpus.CorpusError):
            corpus.withdraw(stored["id"])

    def test_retrieval_ranks_the_matching_language_above_unrelated_text(self):
        from backend.comparison.matching import tokenize
        stored, bodies = {}, {}
        for text, label in [(UZ, "uz"), (RU, "ru"), (EN, "en"), (UNRELATED, "other")]:
            bodies[label] = self.unique(text)
            stored[label] = self.add(bodies[label], f"ret-{label}-" + uuid.uuid4().hex[:6])["id"]
        for label in ("uz", "ru", "en"):
            with self.subTest(language=label):
                found, limit = corpus.candidates(tokenize(bodies[label]))
                self.assertLessEqual(len(found), limit)
                ranked = [c["id"] for c in found]
                self.assertIn(stored[label], ranked)
                if stored["other"] in ranked:
                    self.assertLess(ranked.index(stored[label]), ranked.index(stored["other"]))

    def test_unrelated_document_produces_no_matching_passage(self):
        from backend.comparison.matching import tokenize
        body = self.unique(UZ)
        stored = self.add(body, "neg-" + uuid.uuid4().hex[:8])
        far = ("kompyuter tarmogi protokol server marshrutizator kabel signal uzatish tezligi oshdi "
               "va yangi uskunalar sinovdan otkazildi deb qayd etildi hisobotda")
        found, _ = corpus.candidates(tokenize(far))
        if stored["id"] in [c["id"] for c in found]:
            # Retrieval may still rank it; the shingle algorithm must find nothing.
            from backend.comparison.matching import compare
            loaded = corpus.load_for_comparison(stored["id"])
            result = compare(extracted(far, "far.txt"), [loaded])
            self.assertEqual(result["coverage_percent"], 0.0)
            self.assertEqual(result["sources"][0]["matches"], [])

    def test_listing_and_withdrawn_filter(self):
        stored = self.add(self.unique(EN), "list-" + uuid.uuid4().hex[:8])
        active = corpus.list_documents(1, "active")
        self.assertIn(stored["id"], [i["id"] for i in active["items"]])
        corpus.withdraw(stored["id"])
        self.assertNotIn(stored["id"], [i["id"] for i in corpus.list_documents(1, "active")["items"]])
        self.assertIn(stored["id"], [i["id"] for i in corpus.list_documents(1, "withdrawn")["items"]])

    def test_runtime_role_cannot_delete_or_rewrite_corpus_provenance(self):
        stored = self.add(self.unique(UZ + " himoya"), "guard-" + uuid.uuid4().hex[:8])
        attempts = [("delete", "DELETE FROM antiplagiat.corpus_documents WHERE id=%s"),
                    ("rewrite permission", "UPDATE antiplagiat.corpus_documents SET permission_basis='x' WHERE id=%s"),
                    ("rewrite digest", "UPDATE antiplagiat.corpus_documents SET content_sha256=repeat('0',64) WHERE id=%s"),
                    ("delete chunks", "DELETE FROM antiplagiat.corpus_chunks WHERE corpus_document_id=%s")]
        for label, statement in attempts:
            with self.subTest(attempt=label), self.assertRaises(Exception):
                with persistence.database(self.runtime) as conn:
                    conn.execute(statement, (stored["id"],))


class CorpusUploadFormatTests(CorpusFixture, unittest.TestCase):
    """POST /corpus/documents end-to-end (corpus_api.add -> ingest() ->
    run_worker(mode="extract") -> corpus.add_document()), through the
    sandboxed extraction worker -- never exercised by CorpusDatabaseTests,
    which bypasses extraction entirely by calling corpus.add_document()
    directly with a hand-built "extracted" dict. Covers every format the
    admin corpus upload endpoint accepts (TXT/DOCX/PDF, see
    backend/corpus_api.py's CorpusUpload.headers_finished()), plus the
    scanned-PDF rejection (no text layer -> no OCR -> explicit error, never
    an empty/near-empty corpus document).
    """

    def corpus_upload(self, name, content, **field_overrides):
        fields = {"title": "upload-" + uuid.uuid4().hex[:8], "author_display": "Sinov Muallif",
                  "doc_type": "bmi", "year": "2024", "language_hint": "uz", "source_note": "sinov",
                  "permission_basis": "Sinov uchun akademiya ruxsati", **field_overrides}
        body, kind = multipart([("file", name, content)] +
                               [(field, field, value.encode()) for field, value in fields.items()])
        sent = False

        async def receive():
            nonlocal sent
            if sent:
                return {"type": "http.disconnect"}
            sent = True
            return {"type": "http.request", "body": body, "more_body": False}

        scope = {"type": "http", "method": "POST", "scheme": "http", "path": "/corpus/documents",
                 "query_string": b"", "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 10),
                 "headers": [(b"content-type", kind.encode()), (b"content-length", str(len(body)).encode())]}
        with patch.object(corpus_api.auth, "require_corpus_manager",
                          return_value={"id": str(self.manager_id), "role": "kafedra_mudiri"}):
            return asyncio.run(corpus_api.add(Request(scope, receive)))

    def payload(self, response):
        return json.loads(bytes(response.body))

    def stored_row(self, document_id):
        with persistence.database(self.admin) as conn:
            doc = conn.execute("SELECT extracted_text, segments, char_count FROM antiplagiat.corpus_documents"
                               " WHERE id=%s", (document_id,)).fetchone()
            chunks = conn.execute("SELECT chunk_text, char_start, char_end FROM antiplagiat.corpus_chunks"
                                  " WHERE corpus_document_id=%s ORDER BY chunk_index", (document_id,)).fetchall()
        return doc, chunks

    def test_txt_upload_through_the_real_endpoint(self):
        # The only format CorpusDatabaseTests' self.add() already covers --
        # but that helper skips extraction; this goes through the real
        # endpoint (including the sandboxed worker) for the first time.
        text = self.unique(UZ)
        response = self.corpus_upload("real.txt", text.encode())
        self.assertEqual(response.status_code, 200)
        stored = self.payload(response)
        doc, chunks = self.stored_row(stored["id"])
        self.assertEqual(doc["extracted_text"], text)
        self.assertEqual(doc["char_count"], len(text))
        for chunk in chunks:
            self.assertEqual(text[chunk["char_start"]:chunk["char_end"]], chunk["chunk_text"])

    def test_docx_upload_preserves_text_segments_and_offsets(self):
        text = self.unique(UZ)
        response = self.corpus_upload("real.docx", docx(text=text))
        self.assertEqual(response.status_code, 200)
        stored = self.payload(response)
        doc, chunks = self.stored_row(stored["id"])
        self.assertEqual(doc["extracted_text"], text)
        self.assertEqual(doc["segments"][0]["kind"], "paragraph")
        self.assertGreaterEqual(len(chunks), 1)
        for chunk in chunks:
            self.assertEqual(text[chunk["char_start"]:chunk["char_end"]], chunk["chunk_text"])

    def test_pdf_with_text_layer_preserves_text_segments_and_offsets(self):
        text = self.unique(EN)
        response = self.corpus_upload("real.pdf", pdf(text=text))
        self.assertEqual(response.status_code, 200)
        stored = self.payload(response)
        doc, chunks = self.stored_row(stored["id"])
        self.assertEqual(doc["extracted_text"], text)
        self.assertEqual(doc["segments"][0]["kind"], "page")
        self.assertGreaterEqual(len(chunks), 1)
        for chunk in chunks:
            self.assertEqual(text[chunk["char_start"]:chunk["char_end"]], chunk["chunk_text"])

    def test_scanned_pdf_is_rejected_not_ingested_as_empty(self):
        before = len(corpus.list_documents(1, "active")["items"])
        response = self.corpus_upload("scan.pdf", pdf(text="", scan=True))
        self.assertEqual(response.status_code, 422)
        error = self.payload(response)["error"]
        self.assertEqual(error["code"], "no_text_layer")
        self.assertEqual(error["file"], "scan.pdf")
        # No partial/empty document was left behind -- ingest() never even
        # reached corpus.add_document(), since extraction failed first.
        self.assertEqual(len(corpus.list_documents(1, "active")["items"]), before)

    def test_blank_pdf_without_any_text_is_rejected_the_same_way(self):
        response = self.corpus_upload("blank.pdf", pdf(text=""))
        self.assertEqual(response.status_code, 422)
        self.assertEqual(self.payload(response)["error"]["code"], "no_text_layer")


class CorpusBatchIngestTests(CorpusFixture, unittest.TestCase):
    """backend.manage.corpus_add_batch(): many files/folders in one CLI run,
    shared metadata, one result per file, one bad file never stops the rest.
    """

    SHARED_INPUTS = ["Sinov Muallif", "bmi", "uz", "sinov", "Sinov uchun akademiya ruxsati", "", ""]

    def write(self, folder, name, content):
        path = Path(folder) / name
        path.write_bytes(content)
        return path

    def test_mixed_batch_reports_added_duplicate_and_error_per_file_and_continues(self):
        with tempfile.TemporaryDirectory() as folder:
            existing_text = self.unique(UZ)
            self.add(existing_text, "pre-existing-" + uuid.uuid4().hex[:8], raw=existing_text.encode())
            good_txt = self.write(folder, "a-good.txt", self.unique(EN).encode())
            good_docx = self.write(folder, "b-good.docx", docx(text=self.unique(UZ)))
            duplicate = self.write(folder, "c-duplicate.txt", existing_text.encode())
            bad_scan = self.write(folder, "d-scan.pdf", pdf(text="", scan=True))
            with patch("builtins.input", side_effect=list(self.SHARED_INPUTS)):
                results = manage.corpus_add_batch(self.admin, [folder], "corpus.manager")
            by_name = {Path(r["path"]).name: r for r in results}
            self.assertEqual(len(results), 4)
            self.assertEqual(by_name["a-good.txt"]["status"], "added")
            self.assertEqual(by_name["b-good.docx"]["status"], "added")
            self.assertEqual(by_name["c-duplicate.txt"]["status"], "duplicate")
            self.assertEqual(by_name["d-scan.pdf"]["status"], "error")
            self.assertEqual(by_name["d-scan.pdf"]["code"], "no_text_layer")
            # Both successes actually persisted, with the filename stem as title.
            with persistence.database(self.admin) as conn:
                titles = {row["original_filename"]: row["title"] for row in conn.execute(
                    "SELECT original_filename, title FROM antiplagiat.corpus_documents WHERE id = ANY(%s)",
                    ([by_name["a-good.txt"]["id"], by_name["b-good.docx"]["id"]],)).fetchall()}
            self.assertEqual(titles["a-good.txt"], "a-good")
            self.assertEqual(titles["b-good.docx"], "b-good")

    def test_one_file_failing_does_not_stop_files_that_come_after_it(self):
        with tempfile.TemporaryDirectory() as folder:
            # Empty .txt matches the batch's own extension filter (so the
            # directory scan does not silently skip it, unlike an
            # unsupported extension -- see test_a_single_file_path_and_a_
            # directory_can_be_combined) but fails extraction ("empty").
            self.write(folder, "a-bad.txt", b"")
            self.write(folder, "b-good.txt", self.unique(RU).encode())
            with patch("builtins.input", side_effect=list(self.SHARED_INPUTS)):
                results = manage.corpus_add_batch(self.admin, [folder], "corpus.manager")
            by_name = {Path(r["path"]).name: r for r in results}
            self.assertEqual(by_name["a-bad.txt"]["status"], "error")
            self.assertEqual(by_name["a-bad.txt"]["code"], "empty")
            self.assertEqual(by_name["b-good.txt"]["status"], "added")

    def test_missing_permission_basis_aborts_before_touching_any_file(self):
        with tempfile.TemporaryDirectory() as folder:
            tag = uuid.uuid4().hex[:8]
            self.write(folder, f"a-{tag}.txt", self.unique(UZ).encode())
            self.write(folder, f"b-{tag}.txt", self.unique(EN).encode())
            inputs = ["Sinov Muallif", "bmi", "uz", "sinov", "", ""]  # empty permission_basis
            with patch("builtins.input", side_effect=inputs):
                with self.assertRaises(ValueError):
                    manage.corpus_add_batch(self.admin, [folder], "corpus.manager")
            with persistence.database(self.admin) as conn:
                found = conn.execute("SELECT count(*) AS n FROM antiplagiat.corpus_documents"
                                     " WHERE original_filename IN (%s, %s)",
                                     (f"a-{tag}.txt", f"b-{tag}.txt")).fetchone()
            self.assertEqual(found["n"], 0)

    def test_a_single_file_path_and_a_directory_can_be_combined(self):
        with tempfile.TemporaryDirectory() as folder:
            self.write(folder, "inside.txt", self.unique(UZ).encode())
            self.write(folder, "ignored.md", b"not a corpus format, but inside a directory -- skipped silently")
            with tempfile.TemporaryDirectory() as other:
                standalone = self.write(other, "standalone.txt", self.unique(EN).encode())
                with patch("builtins.input", side_effect=list(self.SHARED_INPUTS)):
                    results = manage.corpus_add_batch(self.admin, [folder, str(standalone)], "corpus.manager")
            by_name = {Path(r["path"]).name: r for r in results}
            self.assertEqual(set(by_name), {"inside.txt", "standalone.txt"})  # ignored.md never appears
            self.assertEqual(by_name["inside.txt"]["status"], "added")
            self.assertEqual(by_name["standalone.txt"]["status"], "added")

    def test_requires_admin_or_corpus_manager_account(self):
        with tempfile.TemporaryDirectory() as folder:
            self.write(folder, "a.txt", self.unique(UZ).encode())
            with patch("builtins.input", side_effect=list(self.SHARED_INPUTS)):
                with self.assertRaises(ValueError):
                    manage.corpus_add_batch(self.admin, [folder], "corpus.reader")


class CorpusComparisonTests(CorpusFixture, unittest.TestCase):
    """The compare endpoint with the corpus flag off and on."""

    def request(self, body, content_type, include_corpus=False, role="talaba", normalization="v2",
                idempotency_key=None):
        sent = False
        async def receive():
            nonlocal sent
            if sent:
                return {"type": "http.disconnect"}
            sent = True
            return {"type": "http.request", "body": body, "more_body": False}
        query = []
        if include_corpus:
            query.append("include_corpus=true")
        if normalization != "v2":
            query.append(f"normalization={normalization}")
        scope = {"type": "http", "method": "POST", "scheme": "http", "path": "/compare",
                 "query_string": "&".join(query).encode(),
                 "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 10),
                 "headers": [(b"content-type", content_type.encode()), (b"x-antiplagiat-local", b"1"),
                             (b"idempotency-key", (idempotency_key or str(uuid.uuid4())).encode())]}
        owner = str(self.admin_id if role == "admin" else self.user_id)
        with patch.object(api.auth, "require_user", return_value={"id": owner, "role": role}):
            return asyncio.run(api.compare_uploads(Request(scope, receive), include_corpus=include_corpus,
                                                    normalization=normalization))

    def payload(self, response):
        return json.loads(bytes(response.body))

    def test_flag_off_keeps_the_existing_result_shape(self):
        self.add(self.unique(UZ), "off-" + uuid.uuid4().hex[:8])
        body, kind = multipart([("document", "t.txt", UZ.encode()), ("sources", "s.txt", UZ.encode())])
        result = self.payload(self.request(body, kind))
        self.assertEqual(result["coverage_percent"], 100.0)
        self.assertEqual(len(result["sources"]), 1)
        self.assertNotIn("corpus", result)
        self.assertNotIn("excerpt_policy", result)
        self.assertTrue(all("corpus" not in s for s in result["sources"]))

    def test_flag_on_adds_the_corpus_candidate_with_usable_offsets(self):
        # unique(), not bare UZ: otherwise this document ties exactly (same
        # ts_rank -- the shared UZ content, nothing more) with every other
        # test's own self.unique(UZ)/UZ corpus document across this whole
        # module's shared cluster, and DEFAULT_CANDIDATES then keeps only
        # the lowest-UUID few -- order/UUID-dependent, not reproducible.
        text = self.unique(UZ)
        stored = self.add(text, "on-" + uuid.uuid4().hex[:8])
        document = text + " Qoshimcha mustaqil xulosa qismi bu yerda yozilgan."
        body, kind = multipart([("document", "t.txt", document.encode()),
                                ("sources", "s.txt", UNRELATED.encode())])
        result = self.payload(self.request(body, kind, include_corpus=True))
        self.assertEqual(result["corpus"]["retrieval_policy"], "pg-fts-candidate-v1")
        self.assertEqual(result["corpus"]["fts_configuration"], "simple")
        self.assertGreaterEqual(result["corpus"]["candidates_compared"], 1)
        self.assertTrue(any("limit tufayli" in line for line in result["limitations"]))
        corpus_sources = [s for s in result["sources"] if s.get("corpus")]
        self.assertEqual(len(corpus_sources), result["corpus"]["candidates_compared"])
        source = next(s for s in corpus_sources if s["corpus"]["id"] == stored["id"])
        self.assertTrue(source["matches"])
        match = source["matches"][0]
        self.assertEqual(result["document"]["text"][match["document"]["start"]:match["document"]["end"]],
                         match["document"]["text"])
        self.assertIn(match["source"]["text"], text)
        self.assertGreater(source["coverage_percent"], 0)
        self.assertLessEqual(result["coverage_percent"], 100.0)

    def test_corpus_only_without_manual_sources_succeeds(self):
        unique_uz = self.unique(UZ)
        stored = self.add(unique_uz, "corpus-only-" + uuid.uuid4().hex[:8])
        document = unique_uz + " Qoshimcha mustaqil xulosa qismi bu yerda yozilgan."
        body, kind = multipart([("document", "t.txt", document.encode())])
        result = self.payload(self.request(body, kind, include_corpus=True))
        self.assertGreaterEqual(result["corpus"]["candidates_compared"], 1)
        corpus_sources = [s for s in result["sources"] if s.get("corpus")]
        self.assertEqual(len(corpus_sources), result["corpus"]["candidates_compared"])
        self.assertTrue(any(s["corpus"]["id"] == stored["id"] for s in corpus_sources))
        self.assertGreater(result["coverage_percent"], 0)

    def test_neither_manual_sources_nor_corpus_is_rejected(self):
        body, kind = multipart([("document", "t.txt", UZ.encode())])
        response = self.request(body, kind, include_corpus=False)
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.payload(response)["error"]["code"], "no_sources")

    def test_normalization_defaults_to_v2_and_v3_is_recorded_when_requested(self):
        self.add(self.unique(UZ), "norm-" + uuid.uuid4().hex[:8])
        body, kind = multipart([("document", "t.txt", UZ.encode()), ("sources", "s.txt", UNRELATED.encode())])
        default_result = self.payload(self.request(body, kind, include_corpus=True))
        self.assertEqual(default_result["corpus"]["normalization"], "v2")
        self.assertFalse(any("uz-latin-v3" in line for line in default_result["limitations"]))
        body2, kind2 = multipart([("document", "t.txt", UZ.encode()), ("sources", "s.txt", UNRELATED.encode())])
        v3_result = self.payload(self.request(body2, kind2, include_corpus=True, normalization="v3"))
        self.assertEqual(v3_result["corpus"]["normalization"], "v3")
        self.assertTrue(any("uz-latin-v3" in line for line in v3_result["limitations"]))

    def test_normalization_rejects_unknown_value(self):
        body, kind = multipart([("document", "t.txt", UZ.encode()), ("sources", "s.txt", UNRELATED.encode())])
        response = self.request(body, kind, include_corpus=True, normalization="v4")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(self.payload(response)["error"]["code"], "normalization_invalid")

    def test_normalization_v3_without_corpus_is_ignored_not_an_error(self):
        body, kind = multipart([("document", "t.txt", UZ.encode()), ("sources", "s.txt", UZ.encode())])
        result = self.payload(self.request(body, kind, include_corpus=False, normalization="v3"))
        self.assertNotIn("corpus", result)  # corpus retrieval never ran; nothing to normalize

    def test_v3_matching_finds_what_v3_retrieval_only_misses(self):
        # Stored and checked text share every content word's STEM but use
        # different suffixes throughout (docs/decisions.md §5): "v3" finds
        # the candidate via retrieval (fts_v3) but still matches with the
        # unchanged v2 exact/shingle algorithm, so the morphological run is
        # never flagged. "v3-matching" additionally matches through
        # uz-latin-v3-stemmed keys, so the same run IS flagged -- and still
        # highlights the full, original, checked-side word (with its own
        # suffix), never the stored side's different suffix or the stem.
        stored_words = ["kitoblarni", "talabalarga", "maktablarda",
                        "universitetlarning", "mashqlarini", "darslarimizda"]
        checked_words = ["kitoblardan", "talabalardan", "maktablardan",
                         "universitetlardan", "mashqlaridan", "darslarimizdan"]
        stored_text = " ".join(stored_words)
        checked_text = " ".join(checked_words) + " Qoshimcha mustaqil xulosa qismi bu yerda yozilgan."
        stored = self.add(stored_text, "morph-" + uuid.uuid4().hex[:8])
        body, kind = multipart([("document", "t.txt", checked_text.encode())])

        v3_result = self.payload(self.request(body, kind, include_corpus=True, normalization="v3"))
        v3_source = next((s for s in v3_result["sources"] if s.get("corpus", {}).get("id") == stored["id"]), None)
        self.assertIsNotNone(v3_source)  # retrieval found it
        self.assertEqual(v3_source["matches"], [])  # but v2 matching never flags a suffix-only variant
        self.assertEqual(v3_result["coverage_percent"], 0.0)

        body2, kind2 = multipart([("document", "t.txt", checked_text.encode())])
        matching_result = self.payload(self.request(body2, kind2, include_corpus=True,
                                                     normalization="v3-matching"))
        self.assertEqual(matching_result["parameters"]["algorithm_version"], "lexical-shingle-v2")
        self.assertEqual(matching_result["parameters"]["normalization_version"], "uz-latin-v3")
        self.assertEqual(matching_result["corpus"]["normalization"], "v3-matching")
        matching_source = next(s for s in matching_result["sources"] if s.get("corpus", {}).get("id") == stored["id"])
        self.assertTrue(matching_source["matches"])
        match = matching_source["matches"][0]
        # Highlighted text is the full original CHECKED-side word (with its
        # own suffix), read back from the document's own original text.
        self.assertEqual(checked_text[match["document"]["start"]:match["document"]["end"]],
                         match["document"]["text"])
        for word in checked_words:
            self.assertIn(word, match["document"]["text"])
        self.assertGreater(matching_result["coverage_percent"], 0.0)
        self.assertTrue(any("v3 + matching" in line or "uz-latin-v3 + matching" in line
                            for line in matching_result["limitations"]))

    def test_same_idempotency_key_with_different_normalization_conflicts_rather_than_silently_reusing(self):
        self.add(self.unique(UZ), "norm-conflict-" + uuid.uuid4().hex[:8])
        key = str(uuid.uuid4())
        body, kind = multipart([("document", "t.txt", UZ.encode()), ("sources", "s.txt", UNRELATED.encode())])
        first = self.request(body, kind, include_corpus=True, normalization="v2", idempotency_key=key)
        self.assertEqual(first.status_code, 200)
        body2, kind2 = multipart([("document", "t.txt", UZ.encode()), ("sources", "s.txt", UNRELATED.encode())])
        with self.assertRaises(persistence.ServiceError) as raised:
            self.request(body2, kind2, include_corpus=True, normalization="v3", idempotency_key=key)
        self.assertEqual((raised.exception.status, raised.exception.code), (409, "request_conflict"))

    def test_non_admin_response_never_carries_full_corpus_text(self):
        filler = " ".join(f"toldiruvchi{i} jumla matni" for i in range(120))
        secret = "MAXFIYKORPUSJUMLASI faqat korpusda turadi va javobga chiqmasligi kerak"
        self.add(f"{UZ} {filler} {secret}", "leak-" + uuid.uuid4().hex[:8])
        body, kind = multipart([("document", "t.txt", UZ.encode()),
                                ("sources", "s.txt", UNRELATED.encode())])
        response = self.request(body, kind, include_corpus=True)
        raw = bytes(response.body).decode("utf-8")
        result = json.loads(raw)
        source = next(s for s in result["sources"] if s.get("corpus"))
        self.assertNotIn("text", source)
        self.assertNotIn("segments", source)
        self.assertTrue(source["text_withheld"])
        for match in source["matches"]:
            excerpt = match["source"]["excerpt"]
            self.assertLessEqual(len(excerpt["before"]), corpus.CORPUS_CONTEXT_CHARS)
            self.assertLessEqual(len(excerpt["after"]), corpus.CORPUS_CONTEXT_CHARS)
        self.assertEqual(result["excerpt_policy"]["context_chars"], corpus.CORPUS_CONTEXT_CHARS)
        # Corpus text away from the matched passage must never be returned.
        self.assertNotIn("MAXFIYKORPUSJUMLASI", raw)
        self.assertNotIn("toldiruvchi60", raw)

    def test_metadata_only_source_withholds_every_excerpt_but_still_counts_coverage(self):
        # A base sentence sharing no vocabulary with UZ/RU/EN/UNRELATED, so this
        # document never becomes a retrieval candidate for another test's
        # plain-UZ query (and vice versa) -- the source is also picked out by
        # its own stored id below, not just "the first corpus source", in case
        # retrieval ever does return more than one candidate.
        base = self.unique("Kompyuter tizimlarida malumotlar bazasini loyihalashtirish "
                            "asoslari keng yoritilgan va amaliy misollar orqali tushuntirilgan")
        filler = " ".join(f"metaonlytoldiruvchi{i} jumla matni" for i in range(120))
        secret = "METAONLYMAXFIYKORPUSJUMLASI faqat korpusda turadi va javobga chiqmasligi kerak"
        stored = self.add(f"{base} {filler} {secret}", "metaonly-" + uuid.uuid4().hex[:8],
                          visibility="metadata_only")
        document = base + " Qoshimcha mustaqil xulosa qismi bu yerda yozilgan."
        body, kind = multipart([("document", "t.txt", document.encode()),
                                ("sources", "s.txt", UNRELATED.encode())])
        response = self.request(body, kind, include_corpus=True)
        raw = bytes(response.body).decode("utf-8")
        result = self.payload(response)
        corpus_sources = [s for s in result["sources"] if s.get("corpus")]
        source = next(s for s in corpus_sources if s["corpus"]["id"] == stored["id"])
        self.assertNotIn("text", source)
        self.assertNotIn("segments", source)
        self.assertTrue(source["text_withheld"])
        self.assertTrue(source["restricted"])
        self.assertEqual(source["restriction_reason"], corpus.RESTRICTED_REASON)
        self.assertTrue(source["matches"])  # moslik topiladi
        for match in source["matches"]:
            self.assertNotIn("text", match["source"])
            self.assertNotIn("excerpt", match["source"])
        self.assertGreater(source["coverage_percent"], 0)  # foizga kiradi
        self.assertGreater(result["coverage_percent"], 0)
        # Not even the matched passage itself may leak, unlike a plain excerpt source.
        self.assertNotIn("METAONLYMAXFIYKORPUSJUMLASI", raw)
        self.assertNotIn("metaonlytoldiruvchi60", raw)

    def test_personal_report_text_never_reaches_the_corpus(self):
        before = corpus.list_documents(1, "all")["items"]
        secret = "Shaxsiy hisobot matni " + uuid.uuid4().hex + " korpusga tushmasligi kerak albatta"
        body, kind = multipart([("document", "p.txt", secret.encode()),
                                ("sources", "q.txt", secret.encode())])
        for flag in (False, True):
            with self.subTest(include_corpus=flag):
                self.payload(self.request(body, kind, include_corpus=flag))
        after = corpus.list_documents(1, "all")["items"]
        self.assertEqual([i["id"] for i in before], [i["id"] for i in after])
        with persistence.database(self.admin) as conn:
            hit = conn.execute("SELECT count(*) AS n FROM antiplagiat.corpus_chunks"
                               " WHERE chunk_text LIKE %s", ("%" + secret[:40] + "%",)).fetchone()["n"]
            docs = conn.execute("SELECT count(*) AS n FROM antiplagiat.corpus_documents"
                                " WHERE extracted_text LIKE %s", ("%" + secret[:40] + "%",)).fetchone()["n"]
        self.assertEqual((hit, docs), (0, 0))


class CorpusExcerptDefenseTests(CorpusFixture, unittest.TestCase):
    """FAZA 3: per-user x per-document cumulative excerpt budget, its audit
    log, and the persisted per-user rate limit -- docs/decisions.md Sect.2.
    """

    def request(self, body, content_type, include_corpus=True, user_id=None,
                idempotency_key=None):
        sent = False

        async def receive():
            nonlocal sent
            if sent:
                return {"type": "http.disconnect"}
            sent = True
            return {"type": "http.request", "body": body, "more_body": False}
        query = ["include_corpus=true"] if include_corpus else []
        scope = {"type": "http", "method": "POST", "scheme": "http", "path": "/compare",
                 "query_string": "&".join(query).encode(),
                 "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 10),
                 "headers": [(b"content-type", content_type.encode()), (b"x-antiplagiat-local", b"1"),
                             (b"idempotency-key", (idempotency_key or str(uuid.uuid4())).encode())]}
        owner = str(user_id or self.user_id)
        with patch.object(api.auth, "require_user", return_value={"id": owner, "role": "talaba"}):
            return asyncio.run(api.compare_uploads(Request(scope, receive), include_corpus=include_corpus))

    def payload(self, response):
        return json.loads(bytes(response.body))

    def audit_rows(self, user_id, document_id):
        with persistence.database(self.admin) as conn:
            return conn.execute(
                "SELECT chars_shown, report_id FROM antiplagiat.corpus_excerpt_audit"
                " WHERE user_id=%s AND corpus_document_id=%s", (user_id, document_id)).fetchall()

    def test_budget_exhaustion_withholds_text_but_keeps_match_and_percent(self):
        match_text = self.unique("Byudjet sinovi uchun maxsus noyob jumla namunasi butunlay")
        stored = self.add(match_text + " qoshimcha toldiruvchi gap shu yerda.",
                          "budget-" + uuid.uuid4().hex[:8])
        # A tiny, exact budget: one disclosure of match_text fits (floor ==
        # ceiling == its own length), a second one for the same document
        # does not -- deterministic regardless of document length.
        with patch.object(corpus, "CORPUS_DOCUMENT_BUDGET_FLOOR", len(match_text)), \
                patch.object(corpus, "CORPUS_DOCUMENT_BUDGET_CEILING", len(match_text)):
            document = match_text + " Mustaqil xulosa qismi shu yerda yoziladi aniq."
            body, kind = multipart([("document", "t.txt", document.encode())])
            first = self.payload(self.request(body, kind))
            source = next(s for s in first["sources"] if s.get("corpus", {}).get("id") == stored["id"])
            self.assertTrue(source["matches"])
            match = source["matches"][0]
            self.assertIn("text", match["source"])
            self.assertNotIn("budget_exhausted", match["source"])
            first_percent = source["coverage_percent"]
            self.assertGreater(first_percent, 0)
            self.assertEqual(len(self.audit_rows(self.user_id, stored["id"])), 1)

            body2, kind2 = multipart([("document", "t.txt", document.encode())])
            second = self.payload(self.request(body2, kind2))
            source2 = next(s for s in second["sources"] if s.get("corpus", {}).get("id") == stored["id"])
            match2 = source2["matches"][0]
            # Budget spent: no text passage any more...
            self.assertNotIn("text", match2["source"])
            self.assertTrue(match2["source"]["budget_exhausted"])
            self.assertEqual(match2["source"]["budget_exhausted_reason"], corpus.BUDGET_EXHAUSTED_REASON)
            # ...but match existence, location and coverage percent are unaffected.
            self.assertEqual(match2["source"]["start"], match["source"]["start"])
            self.assertEqual(source2["coverage_percent"], first_percent)
            self.assertEqual(second["coverage_percent"], first["coverage_percent"])
            # Still exactly one audit row (second disclosure was refused, not logged).
            self.assertEqual(len(self.audit_rows(self.user_id, stored["id"])), 1)

    def test_reopening_a_saved_report_does_not_respend_the_budget(self):
        match_text = self.unique("Qayta ochish sinovi uchun alohida noyob jumla")
        stored = self.add(match_text + " qoldiq toldiruvchi matn shu joyda davom etadi.",
                          "reopen-" + uuid.uuid4().hex[:8])
        document = match_text + " Mustaqil qism shu yerda yoziladi."
        body, kind = multipart([("document", "t.txt", document.encode())])
        saved = self.payload(self.request(body, kind))
        self.assertEqual(len(self.audit_rows(self.user_id, stored["id"])), 1)
        for _ in range(5):
            reports.get(str(self.user_id), saved["report_id"])
        # Reading the same saved report repeatedly spends nothing new.
        self.assertEqual(len(self.audit_rows(self.user_id, stored["id"])), 1)

    def test_metadata_only_document_never_spends_the_budget(self):
        match_text = self.unique("Metadata only byudjet sinovi uchun maxsus jumla")
        stored = self.add(match_text + " qoldiq matn shu yerda.",
                          "meta-budget-" + uuid.uuid4().hex[:8], visibility="metadata_only")
        document = match_text + " Mustaqil qism shu yerda yoziladi."
        body, kind = multipart([("document", "t.txt", document.encode())])
        result = self.payload(self.request(body, kind))
        source = next(s for s in result["sources"] if s.get("corpus", {}).get("id") == stored["id"])
        self.assertTrue(source["restricted"])
        self.assertTrue(source["matches"])
        self.assertEqual(self.audit_rows(self.user_id, stored["id"]), [])

    def test_audit_log_never_stores_excerpt_text(self):
        match_text = self.unique("Audit jurnali sinovi uchun o'ziga xos jumla MAXFIYBELGI")
        stored = self.add(match_text + " qoldiq matn shu yerda davom etadi.",
                          "audit-" + uuid.uuid4().hex[:8])
        document = match_text + " Mustaqil qism shu yerda yoziladi."
        body, kind = multipart([("document", "t.txt", document.encode())])
        result = self.payload(self.request(body, kind))
        source = next(s for s in result["sources"] if s.get("corpus", {}).get("id") == stored["id"])
        shown_chars = len(source["matches"][0]["source"]["text"])
        rows = self.audit_rows(self.user_id, stored["id"])
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["chars_shown"], shown_chars)
        self.assertEqual(rows[0]["report_id"], uuid.UUID(result["report_id"]))
        # The audit table has no text-bearing column at all -- confirmed directly
        # against the schema, not just this one row's visible fields.
        with persistence.database(self.admin) as conn:
            columns = {r["column_name"] for r in conn.execute(
                "SELECT column_name FROM information_schema.columns WHERE table_schema='antiplagiat'"
                " AND table_name='corpus_excerpt_audit'").fetchall()}
        self.assertEqual(columns, {"id", "user_id", "corpus_document_id", "report_id",
                                   "chars_shown", "created_at"})


class AuditRetentionTests(CorpusFixture, unittest.TestCase):
    """FAZA 4: manual, privileged-only retention cleanup for
    corpus_excerpt_audit -- docs/decisions.md Sect.13.
    """

    def seed_row(self, age_days):
        stored = self.add(self.unique("Saqlash muddati sinovi uchun alohida jumla"),
                          "retention-" + uuid.uuid4().hex[:8])
        saved = reports.save(str(self.user_id), str(uuid.uuid4()), "a" * 64,
            {"status": "completed", "parameters": {"algorithm_version": "lexical-shingle-v1",
             "normalization_version": "uz-latin-v2"}, "document": {"name": "retention.txt"}})
        row_id = uuid.uuid4()
        with persistence.database(self.admin) as conn:
            conn.execute(
                "INSERT INTO antiplagiat.corpus_excerpt_audit"
                "(id,user_id,corpus_document_id,report_id,chars_shown,created_at)"
                " VALUES (%s,%s,%s,%s,%s,now()-%s::interval)",
                (row_id, self.user_id, stored["id"], saved["report_id"], 42, f"{age_days} days"))
        return row_id

    def test_purge_removes_only_rows_past_the_retention_window(self):
        old_row = self.seed_row(400)
        recent_row = self.seed_row(10)
        removed = corpus.purge_excerpt_audit(self.admin, older_than_days=365)
        self.assertGreaterEqual(removed, 1)
        with persistence.database(self.admin) as conn:
            remaining = {r["id"] for r in conn.execute(
                "SELECT id FROM antiplagiat.corpus_excerpt_audit WHERE id IN (%s,%s)",
                (old_row, recent_row)).fetchall()}
        self.assertEqual(remaining, {recent_row})

    def test_runtime_role_cannot_purge_append_only_table(self):
        # The running application's own account is deliberately SELECT+INSERT
        # only on this table (manage.py's migrate()); only the privileged,
        # interactively-entered account used for "manage.py audit-cleanup" can
        # delete from it.
        with self.assertRaises(persistence.ServiceError) as raised:
            corpus.purge_excerpt_audit(self.runtime, older_than_days=365)
        self.assertEqual(raised.exception.code, "database_unavailable")

    def test_rejects_a_non_positive_window(self):
        for invalid in (0, -1, "365"):
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                corpus.purge_excerpt_audit(self.admin, older_than_days=invalid)


class RateLimitTests(CorpusFixture, unittest.TestCase):
    def fresh_user(self, label):
        # A dedicated account per assertion, never one of CorpusFixture's
        # shared ids: those accumulate counts across every other test in
        # this module's shared cluster, which would make a saturation
        # assertion here depend on unrelated tests' timing/ordering.
        return manage.create_user(self.admin, f"ratelimit.{label}." + uuid.uuid4().hex[:8],
                                  secrets.token_urlsafe(24))

    def test_limit_is_enforced_per_user_and_scope(self):
        saturated = self.fresh_user("saturated")
        for _ in range(rate_limit.LIMITS["corpus"]):
            rate_limit.enforce(saturated, "corpus")
        with self.assertRaises(persistence.ServiceError) as raised:
            rate_limit.enforce(saturated, "corpus")
        self.assertEqual((raised.exception.status, raised.exception.code), (429, "rate_limited"))
        # A different user, or a different scope, has its own independent budget.
        rate_limit.enforce(self.fresh_user("other"), "corpus")
        rate_limit.enforce(saturated, "compare")

    def test_limit_survives_a_simulated_backend_restart(self):
        # Nothing in this process has called enforce() for this user/scope yet --
        # the count below is pre-seeded directly in the database, as if written
        # by a NOW-DEAD earlier process. enforce() still refuses the very next
        # call, proving the limit is read from durable storage, not rebuilt
        # in memory (a real restart would leave this table exactly as-is).
        fresh_user = manage.create_user(self.admin, "ratelimit.restart." + uuid.uuid4().hex[:8],
                                        secrets.token_urlsafe(24))
        with persistence.database(self.admin) as conn:
            conn.execute(
                "INSERT INTO antiplagiat.rate_limit_counters(user_id, scope, window_start, count)"
                " VALUES (%s, 'corpus', date_trunc('minute', now()), %s)",
                (fresh_user, rate_limit.LIMITS["corpus"]))
        with self.assertRaises(persistence.ServiceError) as raised:
            rate_limit.enforce(fresh_user, "corpus")
        self.assertEqual(raised.exception.status, 429)

    def test_corpus_endpoint_rejects_with_429_once_its_limit_is_reached(self):
        # A dedicated admin account, not CLUSTER's shared admin_id, for the
        # same reason as fresh_user() above.
        admin_id = manage.create_user(self.admin, "ratelimit.endpoint-admin." + uuid.uuid4().hex[:8],
                                      secrets.token_urlsafe(24), role="admin")
        with patch.object(corpus_api.rate_limit, "LIMITS", {**rate_limit.LIMITS, "corpus": 2}):
            with patch.object(corpus_api.auth, "require_user",
                              return_value={"id": str(admin_id), "role": "admin"}):
                for _ in range(2):
                    response = corpus_api.listing(Request(
                        {"type": "http", "method": "GET", "path": "/corpus/documents",
                         "query_string": b"", "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 10),
                         "headers": [(b"x-antiplagiat-local", b"1")]}))
                    self.assertEqual(response.status_code, 200)
                with self.assertRaises(persistence.ServiceError) as raised:
                    corpus_api.listing(Request(
                        {"type": "http", "method": "GET", "path": "/corpus/documents",
                         "query_string": b"", "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 10),
                         "headers": [(b"x-antiplagiat-local", b"1")]}))
                self.assertEqual(raised.exception.status, 429)


class CorpusAccessTests(CorpusFixture, unittest.TestCase):
    def scope(self, method, path, query=b""):
        return {"type": "http", "method": method, "scheme": "http", "path": path,
                "query_string": query, "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 10),
                "headers": [(b"x-antiplagiat-local", b"1")]}

    def test_listing_requires_an_admin_session(self):
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.user_id), "role": "talaba"}):
            with self.assertRaises(persistence.ServiceError) as raised:
                corpus_api.listing(Request(self.scope("GET", "/corpus/documents")))
        self.assertEqual(raised.exception.status, 403)
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "admin"}):
            response = corpus_api.listing(Request(self.scope("GET", "/corpus/documents")))
        self.assertEqual(response.status_code, 200)

    def test_withdraw_requires_an_admin_session(self):
        stored = self.add(self.unique(EN + " ruxsat"), "acl-" + uuid.uuid4().hex[:8])
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.user_id), "role": "talaba"}):
            with self.assertRaises(persistence.ServiceError) as raised:
                corpus_api.withdraw(Request(self.scope("POST", "/corpus/documents")), stored["id"])
        self.assertEqual(raised.exception.status, 403)
        self.assertIsNotNone(corpus.load_for_comparison(stored["id"]))

    def test_anonymous_corpus_access_is_unauthenticated(self):
        with self.assertRaises(persistence.ServiceError) as raised:
            corpus_api.listing(Request(self.scope("GET", "/corpus/documents")))
        self.assertEqual(raised.exception.status, 401)

    def test_unknown_identifier_is_not_found_rather_than_a_driver_error(self):
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "admin"}):
            for identifier in ("not-a-uuid", str(uuid.uuid4())):
                with self.subTest(identifier=identifier), self.assertRaises(corpus.CorpusError) as raised:
                    corpus_api.withdraw(Request(self.scope("POST", "/corpus/documents")), identifier)
                self.assertEqual(raised.exception.status, 404)

    def test_kafedra_mudiri_role_has_the_same_access_as_admin(self):
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.manager_id), "role": "kafedra_mudiri"}):
            response = corpus_api.listing(Request(self.scope("GET", "/corpus/documents")))
            self.assertEqual(response.status_code, 200)
            stored = self.add(self.unique(UZ + " manager"), "mgr-" + uuid.uuid4().hex[:8])
            removed = corpus_api.withdraw(Request(self.scope("POST", "/corpus/documents")), stored["id"])
        self.assertEqual(json.loads(bytes(removed.body))["status"], "withdrawn")

    def test_talaba_role_is_refused_like_an_ordinary_user(self):
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.reviewer_id), "role": "talaba"}):
            with self.assertRaises(persistence.ServiceError) as raised:
                corpus_api.listing(Request(self.scope("GET", "/corpus/documents")))
        self.assertEqual(raised.exception.status, 403)


class CorpusKafedraScopingTests(CorpusFixture, unittest.TestCase):
    """roles-phase1 2-bosqich (docs/decisions.md Sect.19): kafedra_mudiri endi
    faqat o'z kafedrasi + kafedrasiz ("umumiy") hujjatlarni ko'radi/boshqaradi;
    admin/super_admin cheklovsiz qoladi; /compare retrieval bundan mustasno.
    """

    def setUp(self):
        super().setUp()
        self.kafedra_a = departments.add(self.admin, "Kafedra A " + uuid.uuid4().hex[:8],
                                         "ka-" + uuid.uuid4().hex[:8])
        self.kafedra_b = departments.add(self.admin, "Kafedra B " + uuid.uuid4().hex[:8],
                                         "kb-" + uuid.uuid4().hex[:8])

    def scope(self, method, path, query=b""):
        return {"type": "http", "method": method, "scheme": "http", "path": path,
                "query_string": query, "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 10),
                "headers": [(b"x-antiplagiat-local", b"1")]}

    def payload(self, response):
        return json.loads(bytes(response.body))

    def manager_of(self, kafedra_id):
        return {"id": str(self.manager_id), "role": "kafedra_mudiri",
               "kafedra_id": str(kafedra_id) if kafedra_id else None}

    def stored_kafedra_id(self, document_id):
        with persistence.database(self.admin) as conn:
            row = conn.execute("SELECT kafedra_id FROM antiplagiat.corpus_documents WHERE id=%s",
                               (document_id,)).fetchone()
        return str(row["kafedra_id"]) if row["kafedra_id"] else None

    def upload_as(self, manager, extra_fields=None):
        """POST /corpus/documents as the given manager dict, optionally with
        a client-supplied kafedra_id (or any other) multipart field.
        """
        fields = {"title": "direct-" + uuid.uuid4().hex[:8], "author_display": "Sinov Muallif",
                  "doc_type": "bmi", "year": "2024", "language_hint": "uz", "source_note": "sinov",
                  "permission_basis": "Sinov uchun akademiya ruxsati", **(extra_fields or {})}
        body, kind = multipart([("file", "direct.txt", self.unique(UZ + " to'g'ridan-to'g'ri yuklash").encode())] +
                               [(field, field, value.encode()) for field, value in fields.items()])
        sent = False

        async def receive():
            nonlocal sent
            if sent:
                return {"type": "http.disconnect"}
            sent = True
            return {"type": "http.request", "body": body, "more_body": False}

        scope = {"type": "http", "method": "POST", "scheme": "http", "path": "/corpus/documents",
                 "query_string": b"", "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 10),
                 "headers": [(b"content-type", kind.encode()), (b"content-length", str(len(body)).encode())]}
        with patch.object(corpus_api.auth, "require_corpus_manager", return_value=manager):
            return asyncio.run(corpus_api.add(Request(scope, receive)))

    def test_kafedra_mudiri_sees_only_own_kafedra_plus_umumiy_in_listing(self):
        doc_a = self.add(self.unique(UZ + " A kafedra"), "scope-a-" + uuid.uuid4().hex[:8],
                         kafedra_id=self.kafedra_a)
        doc_b = self.add(self.unique(UZ + " B kafedra"), "scope-b-" + uuid.uuid4().hex[:8],
                         kafedra_id=self.kafedra_b)
        doc_shared = self.add(self.unique(UZ + " umumiy hujjat"), "scope-shared-" + uuid.uuid4().hex[:8])

        with patch.object(corpus_api.auth, "require_user", return_value=self.manager_of(self.kafedra_a)):
            ids_a = {item["id"] for item in self.payload(
                corpus_api.listing(Request(self.scope("GET", "/corpus/documents"))))["items"]}
        self.assertIn(doc_a["id"], ids_a)
        self.assertIn(doc_shared["id"], ids_a)
        self.assertNotIn(doc_b["id"], ids_a)

        with patch.object(corpus_api.auth, "require_user", return_value=self.manager_of(self.kafedra_b)):
            ids_b = {item["id"] for item in self.payload(
                corpus_api.listing(Request(self.scope("GET", "/corpus/documents"))))["items"]}
        self.assertIn(doc_b["id"], ids_b)
        self.assertIn(doc_shared["id"], ids_b)
        self.assertNotIn(doc_a["id"], ids_b)

        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "admin"}):
            ids_admin = {item["id"] for item in self.payload(
                corpus_api.listing(Request(self.scope("GET", "/corpus/documents"))))["items"]}
        self.assertTrue({doc_a["id"], doc_b["id"], doc_shared["id"]} <= ids_admin)

    def test_admin_can_scope_listing_to_one_chosen_kafedra_via_kafedra_id(self):
        """roles-phase1 2-bosqich kengaytmasi (admin panel kafedra bo'yicha
        ko'rish): admin/super_admin endi kafedra_mudiri ko'radigan AYNAN BIR
        XIL skoplangan ko'rinishni, `kafedra_id` query parametri orqali
        tanlagan bitta kafedrasi bo'yicha oladi.
        """
        doc_a = self.add(self.unique(UZ + " admin A tanlovi"), "scope-admin-a-" + uuid.uuid4().hex[:8],
                         kafedra_id=self.kafedra_a)
        doc_b = self.add(self.unique(UZ + " admin B tanlovi"), "scope-admin-b-" + uuid.uuid4().hex[:8],
                         kafedra_id=self.kafedra_b)
        doc_shared = self.add(self.unique(UZ + " admin umumiy tanlovi"), "scope-admin-shared-" + uuid.uuid4().hex[:8])

        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "admin"}):
            ids_a = {item["id"] for item in self.payload(
                corpus_api.listing(Request(self.scope("GET", "/corpus/documents")),
                                   kafedra_id=str(self.kafedra_a)))["items"]}
        self.assertIn(doc_a["id"], ids_a)
        self.assertIn(doc_shared["id"], ids_a)
        self.assertNotIn(doc_b["id"], ids_a)

    def test_admin_can_scope_listing_to_the_umumiy_bucket_only(self):
        doc_a = self.add(self.unique(UZ + " admin umumiy band A"), "scope-admin-umumiy-a-" + uuid.uuid4().hex[:8],
                         kafedra_id=self.kafedra_a)
        doc_shared = self.add(self.unique(UZ + " admin umumiy band shared"),
                              "scope-admin-umumiy-shared-" + uuid.uuid4().hex[:8])

        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "admin"}):
            ids = {item["id"] for item in self.payload(
                corpus_api.listing(Request(self.scope("GET", "/corpus/documents")),
                                   kafedra_id=corpus.UMUMIY_SCOPE))["items"]}
        self.assertIn(doc_shared["id"], ids)
        self.assertNotIn(doc_a["id"], ids)

    def test_kafedra_mudiri_ignores_a_client_supplied_kafedra_id(self):
        """A kafedra_mudiri's own scope always wins -- it can never widen its
        view to another kafedra by sending a kafedra_id of its own, even
        though that same query parameter is honored for admin/super_admin.
        """
        doc_b = self.add(self.unique(UZ + " mudiri boshqa kafedra urinishi"),
                         "scope-mudiri-escape-" + uuid.uuid4().hex[:8], kafedra_id=self.kafedra_b)
        with patch.object(corpus_api.auth, "require_user", return_value=self.manager_of(self.kafedra_a)):
            ids = {item["id"] for item in self.payload(
                corpus_api.listing(Request(self.scope("GET", "/corpus/documents")),
                                   kafedra_id=str(self.kafedra_b)))["items"]}
        self.assertNotIn(doc_b["id"], ids)

    def test_admin_scoping_rejects_an_invalid_kafedra_id(self):
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "admin"}):
            with self.assertRaises(corpus.CorpusError) as raised:
                corpus_api.listing(Request(self.scope("GET", "/corpus/documents")), kafedra_id="not-a-uuid")
        self.assertEqual(raised.exception.status, 400)

    def test_listing_includes_the_uploaders_display_name(self):
        doc = self.add(self.unique(UZ + " yuklovchi nomi"), "scope-uploader-" + uuid.uuid4().hex[:8])
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "admin"}):
            items = self.payload(corpus_api.listing(Request(self.scope("GET", "/corpus/documents"))))["items"]
        found = next(item for item in items if item["id"] == doc["id"])
        self.assertEqual(found["uploaded_by_user_id"], str(self.admin_id))
        self.assertTrue(found["uploaded_by_username"])

    def test_other_kafedras_document_is_a_404_not_a_403_and_stays_untouched(self):
        doc_b = self.add(self.unique(UZ + " faqat B kafedrasiga"), "scope-404-" + uuid.uuid4().hex[:8],
                         kafedra_id=self.kafedra_b)
        with patch.object(corpus_api.auth, "require_user", return_value=self.manager_of(self.kafedra_a)):
            with self.assertRaises(corpus.CorpusError) as raised:
                corpus_api.detail(Request(self.scope("GET", "/corpus/documents")), doc_b["id"])
            self.assertEqual(raised.exception.status, 404)
            with self.assertRaises(corpus.CorpusError) as raised:
                corpus_api.withdraw(Request(self.scope("POST", "/corpus/documents")), doc_b["id"])
            self.assertEqual(raised.exception.status, 404)
        # Document untouched by the refused attempt -- its own kafedra's manager still withdraws it.
        with patch.object(corpus_api.auth, "require_user", return_value=self.manager_of(self.kafedra_b)):
            removed = corpus_api.withdraw(Request(self.scope("POST", "/corpus/documents")), doc_b["id"])
        self.assertEqual(self.payload(removed)["status"], "withdrawn")

    def test_umumiy_document_is_visible_and_manageable_by_every_kafedra_mudiri(self):
        doc_shared = self.add(self.unique(UZ + " hammaga ochiq"), "scope-umumiy-" + uuid.uuid4().hex[:8])
        with patch.object(corpus_api.auth, "require_user", return_value=self.manager_of(self.kafedra_a)):
            detail_response = corpus_api.detail(Request(self.scope("GET", "/corpus/documents")), doc_shared["id"])
        self.assertEqual(detail_response.status_code, 200)
        with patch.object(corpus_api.auth, "require_user", return_value=self.manager_of(self.kafedra_b)):
            removed = corpus_api.withdraw(Request(self.scope("POST", "/corpus/documents")), doc_shared["id"])
        self.assertEqual(self.payload(removed)["status"], "withdrawn")

    def test_kafedra_mudiri_without_an_assigned_kafedra_only_sees_umumiy(self):
        doc_a = self.add(self.unique(UZ + " tayinlangan"), "scope-noassign-a-" + uuid.uuid4().hex[:8],
                         kafedra_id=self.kafedra_a)
        doc_shared = self.add(self.unique(UZ + " tayinlanmaganlarga umumiy"),
                              "scope-noassign-shared-" + uuid.uuid4().hex[:8])
        with patch.object(corpus_api.auth, "require_user", return_value=self.manager_of(None)):
            ids = {item["id"] for item in self.payload(
                corpus_api.listing(Request(self.scope("GET", "/corpus/documents"))))["items"]}
        self.assertIn(doc_shared["id"], ids)
        self.assertNotIn(doc_a["id"], ids)

    def test_direct_upload_freezes_uploaders_kafedra_at_that_moment(self):
        fields = {"title": "freeze-" + uuid.uuid4().hex[:8], "author_display": "Sinov Muallif",
                  "doc_type": "bmi", "year": "2024", "language_hint": "uz", "source_note": "sinov",
                  "permission_basis": "Sinov uchun akademiya ruxsati"}
        body, kind = multipart([("file", "freeze.txt", self.unique(UZ + " tugma yuklash").encode())] +
                               [(field, field, value.encode()) for field, value in fields.items()])
        sent = False

        async def receive():
            nonlocal sent
            if sent:
                return {"type": "http.disconnect"}
            sent = True
            return {"type": "http.request", "body": body, "more_body": False}

        scope = {"type": "http", "method": "POST", "scheme": "http", "path": "/corpus/documents",
                 "query_string": b"", "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 10),
                 "headers": [(b"content-type", kind.encode()), (b"content-length", str(len(body)).encode())]}
        with patch.object(corpus_api.auth, "require_corpus_manager", return_value=self.manager_of(self.kafedra_a)):
            response = asyncio.run(corpus_api.add(Request(scope, receive)))
        stored = self.payload(response)
        self.assertEqual(self.stored_kafedra_id(stored["id"]), str(self.kafedra_a))

    def test_admin_can_choose_kafedra_id_when_uploading_directly(self):
        """admin/super_admin have no kafedra_id of their own (always NULL),
        so unlike kafedra_mudiri above, an explicit kafedra_id field decides
        where the upload lands instead of being silently frozen to NULL.
        """
        admin = {"id": str(self.admin_id), "role": "admin", "kafedra_id": None}
        response = self.upload_as(admin, {"kafedra_id": str(self.kafedra_a)})
        stored = self.payload(response)
        self.assertEqual(self.stored_kafedra_id(stored["id"]), str(self.kafedra_a))

    def test_admin_upload_without_kafedra_id_defaults_to_umumiy(self):
        admin = {"id": str(self.admin_id), "role": "admin", "kafedra_id": None}
        stored_omitted = self.payload(self.upload_as(admin))
        self.assertIsNone(self.stored_kafedra_id(stored_omitted["id"]))
        stored_umumiy = self.payload(self.upload_as(admin, {"kafedra_id": corpus.UMUMIY_SCOPE}))
        self.assertIsNone(self.stored_kafedra_id(stored_umumiy["id"]))

    def test_admin_upload_rejects_invalid_kafedra_id(self):
        admin = {"id": str(self.admin_id), "role": "admin", "kafedra_id": None}
        with self.assertRaises(corpus.CorpusError) as raised:
            self.upload_as(admin, {"kafedra_id": "not-a-uuid"})
        self.assertEqual(raised.exception.status, 400)

    def test_kafedra_mudiri_cannot_override_own_kafedra_via_upload_field(self):
        """The POST-path analogue of test_kafedra_mudiri_ignores_a_client_
        supplied_kafedra_id above (which only covers the GET listing): a
        kafedra_mudiri's own kafedra_id always wins on upload too, even if
        a spoofed kafedra_id field names a different kafedra.
        """
        response = self.upload_as(self.manager_of(self.kafedra_a), {"kafedra_id": str(self.kafedra_b)})
        stored = self.payload(response)
        self.assertEqual(self.stored_kafedra_id(stored["id"]), str(self.kafedra_a))

    def test_listing_includes_kafedra_display_name(self):
        doc_a = self.add(self.unique(UZ + " nomi bilan A"), "scope-nomi-a-" + uuid.uuid4().hex[:8],
                         kafedra_id=self.kafedra_a)
        doc_shared = self.add(self.unique(UZ + " nomi bilan umumiy"), "scope-nomi-shared-" + uuid.uuid4().hex[:8])
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "admin"}):
            items = self.payload(corpus_api.listing(Request(self.scope("GET", "/corpus/documents"))))["items"]
        found_a = next(item for item in items if item["id"] == doc_a["id"])
        found_shared = next(item for item in items if item["id"] == doc_shared["id"])
        self.assertTrue(found_a["kafedra_nomi"])
        self.assertIsNone(found_shared["kafedra_nomi"])

    def test_teacher_submission_freezes_kafedra_and_approval_queue_is_scoped(self):
        newcomer = manage.create_user(self.admin, "kafedra.ustoz." + uuid.uuid4().hex[:8],
                                      secrets.token_urlsafe(24), role="ustoz")
        fields = {"title": "sub-freeze-" + uuid.uuid4().hex[:8], "author_display": "Sinov Ustoz",
                  "doc_type": "bmi", "permission_basis": "Sinov uchun akademiya ruxsati"}
        body, kind = multipart([("file", "t.txt", self.unique(UZ + " ustoz taklifi").encode())] +
                               [(field, field, value.encode()) for field, value in fields.items()])
        sent = False

        async def receive():
            nonlocal sent
            if sent:
                return {"type": "http.disconnect"}
            sent = True
            return {"type": "http.request", "body": body, "more_body": False}

        scope = {"type": "http", "method": "POST", "scheme": "http", "path": "/corpus/submissions",
                 "query_string": b"", "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 10),
                 "headers": [(b"content-type", kind.encode()), (b"content-length", str(len(body)).encode())]}
        with patch.object(corpus_api.auth, "require_user", return_value={
                "id": str(newcomer), "role": "ustoz", "can_submit_to_corpus": True,
                "kafedra_id": str(self.kafedra_a)}):
            response = asyncio.run(corpus_api.submit(Request(scope, receive)))
        stored = self.payload(response)
        self.assertEqual(self.stored_kafedra_id(stored["id"]), str(self.kafedra_a))

        with patch.object(corpus_api.auth, "require_user", return_value=self.manager_of(self.kafedra_b)):
            with self.assertRaises(corpus.CorpusError) as raised:
                corpus_api.approve(Request(self.scope("POST", "/corpus/documents")), stored["id"])
            self.assertEqual(raised.exception.status, 404)

        with patch.object(corpus_api.auth, "require_user", return_value=self.manager_of(self.kafedra_a)):
            approved = corpus_api.approve(Request(self.scope("POST", "/corpus/documents")), stored["id"])
        self.assertEqual(self.payload(approved)["review_status"], "approved")

    def test_withdrawn_documents_are_hidden_from_admin_and_kafedra_mudiri_listing(self):
        """Browsing what's already been withdrawn is a super_admin-only view
        (the user's own explicit request) -- admin and kafedra_mudiri can
        still withdraw() an active document, they just can't list it
        afterwards. listing() silently clamps status back to "active"
        rather than erroring, so a stale frontend request degrades quietly.
        """
        stored = self.add(self.unique(UZ + " superadmin ko'rish"), "scope-withdrawn-vis-" + uuid.uuid4().hex[:8])
        corpus.withdraw(stored["id"])
        for manager in ({"id": str(self.admin_id), "role": "admin"}, self.manager_of(None)):
            with patch.object(corpus_api.auth, "require_user", return_value=manager):
                for status in ("withdrawn", "all"):
                    ids = {item["id"] for item in self.payload(
                        corpus_api.listing(Request(self.scope("GET", "/corpus/documents")), status=status))["items"]}
                    self.assertNotIn(stored["id"], ids)

    def test_withdrawn_documents_are_visible_to_super_admin_listing(self):
        stored = self.add(self.unique(UZ + " superadmin korinadi"), "scope-withdrawn-super-" + uuid.uuid4().hex[:8])
        corpus.withdraw(stored["id"])
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "super_admin"}):
            ids = {item["id"] for item in self.payload(
                corpus_api.listing(Request(self.scope("GET", "/corpus/documents")), status="withdrawn"))["items"]}
        self.assertIn(stored["id"], ids)

    def test_withdrawn_document_detail_is_a_404_for_admin_but_visible_to_super_admin(self):
        stored = self.add(self.unique(UZ + " superadmin detail"), "scope-withdrawn-detail-" + uuid.uuid4().hex[:8])
        corpus.withdraw(stored["id"])
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "admin"}):
            with self.assertRaises(corpus.CorpusError) as raised:
                corpus_api.detail(Request(self.scope("GET", "/corpus/documents")), stored["id"])
        self.assertEqual(raised.exception.status, 404)
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "super_admin"}):
            response = corpus_api.detail(Request(self.scope("GET", "/corpus/documents")), stored["id"])
        self.assertEqual(self.payload(response)["id"], stored["id"])

    def test_compare_candidate_retrieval_is_unaffected_by_kafedra_scoping(self):
        from backend.comparison.matching import tokenize

        text = self.unique(UZ + " kafedralar aro qidiruv")
        stored = self.add(text, "scope-compare-" + uuid.uuid4().hex[:8], kafedra_id=self.kafedra_b)
        found, _ = corpus.candidates(tokenize(text))
        self.assertIn(stored["id"], [c["id"] for c in found])


class CorpusFanTests(CorpusFixture, unittest.TestCase):
    """fan_id (subjects.py-backed "fan" tag on a corpus document): a pure
    display/filter attribute with no trust boundary, unlike kafedra_id --
    see corpus.resolve_upload_fan_id()'s docstring.
    """

    def setUp(self):
        super().setUp()
        self.fan_a = subjects.add(self.admin, "Fan A " + uuid.uuid4().hex[:8], "fa-" + uuid.uuid4().hex[:8])
        self.fan_b = subjects.add(self.admin, "Fan B " + uuid.uuid4().hex[:8], "fb-" + uuid.uuid4().hex[:8])

    def scope(self, method, path, query=b""):
        return {"type": "http", "method": method, "scheme": "http", "path": path,
                "query_string": query, "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 10),
                "headers": [(b"x-antiplagiat-local", b"1")]}

    def payload(self, response):
        return json.loads(bytes(response.body))

    def stored_fan_id(self, document_id):
        with persistence.database(self.admin) as conn:
            row = conn.execute("SELECT fan_id FROM antiplagiat.corpus_documents WHERE id=%s",
                               (document_id,)).fetchone()
        return str(row["fan_id"]) if row["fan_id"] else None

    def test_resolve_upload_fan_id_accepts_a_real_uuid(self):
        self.assertEqual(corpus.resolve_upload_fan_id(str(self.fan_a)), str(self.fan_a))

    def test_resolve_upload_fan_id_treats_blank_and_umumiy_as_no_subject(self):
        self.assertIsNone(corpus.resolve_upload_fan_id(None))
        self.assertIsNone(corpus.resolve_upload_fan_id(""))
        self.assertIsNone(corpus.resolve_upload_fan_id("   "))
        self.assertIsNone(corpus.resolve_upload_fan_id(corpus.UMUMIY_SCOPE))

    def test_resolve_upload_fan_id_rejects_a_malformed_value(self):
        with self.assertRaises(corpus.CorpusError) as raised:
            corpus.resolve_upload_fan_id("not-a-uuid")
        self.assertEqual(raised.exception.status, 400)

    def test_any_role_may_set_any_fan_id_no_trust_boundary(self):
        """Unlike kafedra_id, fan_id has no role branch at all -- it is set
        from whatever resolve_upload_fan_id() returns regardless of the
        uploader's role (admin, kafedra_mudiri or ustoz/teacher).
        """
        stored = corpus.add_document(
            corpus_metadata("fan-trust-" + uuid.uuid4().hex[:8]), extracted(self.unique(UZ), "f"),
            self.admin_id, self.unique(UZ).encode(), review_status="approved", fan_id=self.fan_a)
        self.assertEqual(self.stored_fan_id(stored["id"]), str(self.fan_a))

    def test_listing_includes_fan_display_name_and_falls_back_to_none(self):
        doc_with_fan = self.add(self.unique(UZ + " fan nomi bilan"), "fan-nomi-" + uuid.uuid4().hex[:8],
                                fan_id=self.fan_a)
        doc_without_fan = self.add(self.unique(UZ + " fansiz hujjat"), "fan-yoq-" + uuid.uuid4().hex[:8])

        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "admin"}):
            items = self.payload(corpus_api.listing(Request(self.scope("GET", "/corpus/documents"))))["items"]
        found_with_fan = next(item for item in items if item["id"] == doc_with_fan["id"])
        found_without_fan = next(item for item in items if item["id"] == doc_without_fan["id"])
        self.assertIsInstance(found_with_fan["fan_nomi"], dict)
        self.assertIn("uz", found_with_fan["fan_nomi"])
        self.assertIsNone(found_without_fan["fan_nomi"])

    def test_listing_can_be_scoped_to_one_fan(self):
        doc_a = self.add(self.unique(UZ + " A fan"), "fan-scope-a-" + uuid.uuid4().hex[:8], fan_id=self.fan_a)
        doc_b = self.add(self.unique(UZ + " B fan"), "fan-scope-b-" + uuid.uuid4().hex[:8], fan_id=self.fan_b)
        doc_none = self.add(self.unique(UZ + " fansiz"), "fan-scope-none-" + uuid.uuid4().hex[:8])

        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "admin"}):
            ids_a = {item["id"] for item in self.payload(
                corpus_api.listing(Request(self.scope("GET", "/corpus/documents")), fan_id=str(self.fan_a)))["items"]}
        self.assertIn(doc_a["id"], ids_a)
        self.assertNotIn(doc_b["id"], ids_a)
        self.assertNotIn(doc_none["id"], ids_a)

    def test_listing_can_be_scoped_to_the_umumiy_no_subject_bucket(self):
        doc_a = self.add(self.unique(UZ + " A fan ikki"), "fan-scope-umumiy-a-" + uuid.uuid4().hex[:8],
                         fan_id=self.fan_a)
        doc_none = self.add(self.unique(UZ + " fansiz ikki"), "fan-scope-umumiy-none-" + uuid.uuid4().hex[:8])

        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "admin"}):
            ids = {item["id"] for item in self.payload(
                corpus_api.listing(Request(self.scope("GET", "/corpus/documents")),
                                  fan_id=corpus.UMUMIY_SCOPE))["items"]}
        self.assertIn(doc_none["id"], ids)
        self.assertNotIn(doc_a["id"], ids)

    def test_listing_rejects_an_invalid_fan_id(self):
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "admin"}):
            with self.assertRaises(corpus.CorpusError) as raised:
                corpus_api.listing(Request(self.scope("GET", "/corpus/documents")), fan_id="not-a-uuid")
        self.assertEqual(raised.exception.status, 400)


class CorpusModerationTests(CorpusFixture, unittest.TestCase):
    """FAZA 2 / roles-phase1: a teacher's (role="ustoz") moderated submission
    queue -- corpus_api.submit/my_submissions for the teacher, corpus_api.
    detail/approve/reject for admin/kafedra_mudiri. "ustoz" has no direct,
    unmoderated path; admin/kafedra_mudiri keep theirs (CorpusUploadFormatTests)
    unchanged.
    """

    def scope(self, method, path, query=b""):
        return {"type": "http", "method": method, "scheme": "http", "path": path,
                "query_string": query, "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 10),
                "headers": [(b"x-antiplagiat-local", b"1")]}

    def payload(self, response):
        return json.loads(bytes(response.body))

    def submit_as(self, role, user_id, text, can_submit_to_corpus=True, auto_approve_submissions=False,
                 **field_overrides):
        # can_submit_to_corpus defaults to True so every existing "ustoz"-role
        # caller in this suite keeps exercising the happy submission path;
        # the flag-enforcement test below passes False explicitly to cover
        # the 403 case. admin/kafedra_mudiri ignore the flag either way
        # (require_teacher lets them through unconditionally).
        fields = {"title": "sub-" + uuid.uuid4().hex[:8], "author_display": "Sinov Ustoz",
                  "doc_type": "bmi", "permission_basis": "Sinov uchun akademiya ruxsati", **field_overrides}
        body, kind = multipart([("file", "t.txt", text.encode())] +
                               [(field, field, str(value).encode()) for field, value in fields.items()])
        sent = False

        async def receive():
            nonlocal sent
            if sent:
                return {"type": "http.disconnect"}
            sent = True
            return {"type": "http.request", "body": body, "more_body": False}

        scope = {"type": "http", "method": "POST", "scheme": "http", "path": "/corpus/submissions",
                 "query_string": b"", "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 10),
                 "headers": [(b"content-type", kind.encode()), (b"content-length", str(len(body)).encode())]}
        with patch.object(corpus_api.auth, "require_user", return_value={
                "id": str(user_id), "role": role, "can_submit_to_corpus": can_submit_to_corpus,
                "auto_approve_submissions": auto_approve_submissions}):
            return asyncio.run(corpus_api.submit(Request(scope, receive)))

    def reject_as(self, role, user_id, document_id, reason):
        body = json.dumps({"reason": reason} if reason is not None else {}).encode()
        sent = False

        async def receive():
            nonlocal sent
            if sent:
                return {"type": "http.disconnect"}
            sent = True
            return {"type": "http.request", "body": body, "more_body": False}

        scope = {"type": "http", "method": "POST", "scheme": "http",
                 "path": f"/corpus/documents/{document_id}/reject", "query_string": b"",
                 "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 10), "headers": []}
        with patch.object(corpus_api.auth, "require_user", return_value={"id": str(user_id), "role": role}):
            return asyncio.run(corpus_api.reject(Request(scope, receive), document_id))

    def test_role_matrix_for_submission_and_moderation(self):
        # A flagged "ustoz" (admin-granted can_submit_to_corpus) may submit for review.
        response = self.submit_as("ustoz", self.user_id, self.unique(
            "Rol matritsasi sinovi uchun alohida mustaqil matn namunasi"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.payload(response)["status"], "pending")
        # admin/kafedra_mudiri may ALSO use this path (not just their own direct,
        # unmoderated /corpus/documents upload) -- require_teacher lets them
        # through unconditionally, regardless of can_submit_to_corpus.
        for role, user_id in (("admin", self.admin_id), ("kafedra_mudiri", self.manager_id)):
            with self.subTest(role=role):
                response = self.submit_as(role, user_id, self.unique("Admin yoki manager sinov matni"))
                self.assertEqual(response.status_code, 200)
        # A flagless "ustoz" (the default, can_submit_to_corpus=false) is refused.
        with self.assertRaises(persistence.ServiceError) as raised:
            self.submit_as("ustoz", self.user_id, self.unique("Bayroqsiz foydalanuvchi sinov matni"),
                           can_submit_to_corpus=False)
        self.assertEqual(raised.exception.status, 403)
        # talaba has no corpus access at all and is refused regardless of the flag
        # (require_teacher only ever grants the flag's effect to TEACHER_SUBMISSION_ROLE).
        with self.assertRaises(persistence.ServiceError) as raised:
            self.submit_as("talaba", self.reviewer_id, self.unique("Talaba sinov matni"))
        self.assertEqual(raised.exception.status, 403)
        # Only admin/kafedra_mudiri may read or act on the moderation queue.
        for role, user_id in (("ustoz", self.user_id), ("talaba", self.reviewer_id)):
            with self.subTest(role=role), patch.object(
                    corpus_api.auth, "require_user", return_value={"id": str(user_id), "role": role}):
                with self.assertRaises(persistence.ServiceError) as raised:
                    corpus_api.listing(Request(self.scope("GET", "/corpus/documents")))
                self.assertEqual(raised.exception.status, 403)
        for role, user_id in (("admin", self.admin_id), ("kafedra_mudiri", self.manager_id)):
            with self.subTest(role=role), patch.object(
                    corpus_api.auth, "require_user", return_value={"id": str(user_id), "role": role}):
                response = corpus_api.listing(Request(self.scope("GET", "/corpus/documents")),
                                              review_status="pending")
                self.assertEqual(response.status_code, 200)

    def set_access_as(self, role, acting_user_id, target_user_id, enabled, direct=None, kafedra_id=None):
        body_fields = {}
        if enabled is not None:
            body_fields["enabled"] = enabled
        if direct is not None:
            body_fields["direct"] = direct
        body = json.dumps(body_fields).encode()
        sent = False

        async def receive():
            nonlocal sent
            if sent:
                return {"type": "http.disconnect"}
            sent = True
            return {"type": "http.request", "body": body, "more_body": False}

        scope = {"type": "http", "method": "POST", "scheme": "http",
                 "path": f"/users/{target_user_id}/corpus-submission-access", "query_string": b"",
                 "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 10), "headers": []}
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(acting_user_id), "role": role, "kafedra_id": kafedra_id}):
            return asyncio.run(corpus_api.set_submission_access(Request(scope, receive), target_user_id))

    def test_can_submit_to_corpus_flag_is_corpus_manager_scoped_and_gates_submission(self):
        kafedra = departments.add(self.admin, "Taklif Kafedrasi " + uuid.uuid4().hex[:8],
                                  "tk-" + uuid.uuid4().hex[:8])
        other_kafedra = departments.add(self.admin, "Boshqa Kafedra " + uuid.uuid4().hex[:8],
                                        "bk-" + uuid.uuid4().hex[:8])
        newcomer = manage.create_user(self.admin, "corpus.newcomer." + uuid.uuid4().hex[:8],
                                      secrets.token_urlsafe(24), role="ustoz")
        with persistence.database(self.admin) as conn:
            conn.execute("UPDATE antiplagiat.users SET kafedra_id=%s WHERE id=%s", (kafedra, newcomer))
        # Flagless by default -> refused, even though the account is "ustoz"-role.
        with self.assertRaises(persistence.ServiceError) as raised:
            self.submit_as("ustoz", newcomer, self.unique("Yangi foydalanuvchi sinov matni"),
                           can_submit_to_corpus=False)
        self.assertEqual(raised.exception.status, 403)

        # kafedra_mudiri OUTSIDE the teacher's own kafedra is refused (404, not
        # 403 -- never reveals the account exists in another kafedra).
        with self.assertRaises(persistence.ServiceError) as raised:
            self.set_access_as("kafedra_mudiri", self.manager_id, newcomer, True, kafedra_id=other_kafedra)
        self.assertEqual(raised.exception.status, 404)

        # kafedra_mudiri of the teacher's OWN kafedra may grant it -- roles-
        # phase1-style scoping, extended here to this endpoint too.
        granted = self.payload(self.set_access_as("kafedra_mudiri", self.manager_id, newcomer, True,
                                                   kafedra_id=kafedra))
        self.assertTrue(granted["can_submit_to_corpus"])
        with persistence.database(self.admin) as conn:
            row = conn.execute("SELECT can_submit_to_corpus,auto_approve_submissions FROM antiplagiat.users"
                               " WHERE id=%s", (newcomer,)).fetchone()
        self.assertTrue(row["can_submit_to_corpus"])
        self.assertFalse(row["auto_approve_submissions"])

        # direct=True in the DB makes a submission skip the review queue entirely
        # (submit_as mocks require_user directly, so pass the resulting flag
        # through it rather than relying on a second lookup of what set_access_as
        # just wrote).
        granted_direct = self.payload(self.set_access_as("kafedra_mudiri", self.manager_id, newcomer, True,
                                                          direct=True, kafedra_id=kafedra))
        self.assertTrue(granted_direct["auto_approve_submissions"])
        direct_response = self.payload(self.submit_as("ustoz", newcomer,
            self.unique("To'g'ridan-to'g'ri qo'shiladigan taklif matni"), auto_approve_submissions=True))
        self.assertEqual(direct_response["status"], "added")
        with persistence.database(self.admin) as conn:
            row = conn.execute("SELECT review_status FROM antiplagiat.corpus_documents WHERE id=%s",
                               (direct_response["id"],)).fetchone()
        self.assertEqual(row["review_status"], "approved")

        # Revoking submission access clears the direct flag too, so a later
        # re-grant never silently inherits a stale direct-add right.
        revoked = self.payload(self.set_access_as("admin", self.admin_id, newcomer, False))
        self.assertFalse(revoked["can_submit_to_corpus"])
        self.assertFalse(revoked["auto_approve_submissions"])

        # A missing/non-boolean 'enabled' is a client error, not silently ignored.
        with self.assertRaises(corpus.CorpusError) as raised:
            self.set_access_as("admin", self.admin_id, newcomer, None)
        self.assertEqual(raised.exception.status, 400)

        # Granting it on a non-"ustoz" account is refused: the flag is only
        # meaningful for the role require_teacher actually checks it on --
        # admin/kafedra_mudiri already pass unconditionally, talaba has no
        # corpus access at all either way.
        with self.assertRaises(persistence.ServiceError) as raised:
            self.set_access_as("admin", self.admin_id, self.reviewer_id, True)
        self.assertEqual(raised.exception.status, 404)

    def list_teachers_as(self, role, acting_user_id, kafedra_id=None, query_string=b""):
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(acting_user_id), "role": role, "kafedra_id": kafedra_id}):
            return asyncio.run(corpus_api.list_teachers(Request(self.scope("GET", "/corpus/teachers", query_string))))

    def test_list_teachers_is_kafedra_scoped_for_kafedra_mudiri(self):
        # /corpus/teachers exists specifically so kafedra_mudiri -- who has no
        # access to the full /admin/users panel at all -- can still see which
        # "ustoz" accounts in its OWN kafedra it may grant/toggle submission
        # access for (via set_submission_access above).
        kafedra = departments.add(self.admin, "Ro'yxat Kafedrasi " + uuid.uuid4().hex[:8],
                                  "rk-" + uuid.uuid4().hex[:8])
        other_kafedra = departments.add(self.admin, "Boshqa Ro'yxat Kafedrasi " + uuid.uuid4().hex[:8],
                                        "brk-" + uuid.uuid4().hex[:8])
        in_kafedra = manage.create_user(self.admin, "corpus.inkafedra." + uuid.uuid4().hex[:8],
                                        secrets.token_urlsafe(24), role="ustoz")
        in_other = manage.create_user(self.admin, "corpus.inother." + uuid.uuid4().hex[:8],
                                      secrets.token_urlsafe(24), role="ustoz")
        with persistence.database(self.admin) as conn:
            conn.execute("UPDATE antiplagiat.users SET kafedra_id=%s WHERE id=%s", (kafedra, in_kafedra))
            conn.execute("UPDATE antiplagiat.users SET kafedra_id=%s WHERE id=%s", (other_kafedra, in_other))

        result = self.payload(self.list_teachers_as("kafedra_mudiri", self.manager_id, kafedra_id=kafedra))
        found_ids = {item["id"] for item in result["items"]}
        self.assertIn(str(in_kafedra), found_ids)
        self.assertNotIn(str(in_other), found_ids)
        self.assertTrue(all(item["role"] == "ustoz" for item in result["items"]))

        # admin/super_admin are unrestricted (they already have /admin/users too).
        unrestricted = self.payload(self.list_teachers_as("admin", self.admin_id))
        unrestricted_ids = {item["id"] for item in unrestricted["items"]}
        self.assertIn(str(in_kafedra), unrestricted_ids)
        self.assertIn(str(in_other), unrestricted_ids)

    def test_unassigned_kafedra_mudiri_is_denied_not_unrestricted(self):
        # Regression: an unassigned kafedra_mudiri (kafedra_id=None, a state
        # corpus.manager_scope() already has to account for) must NOT be
        # treated the same as an admin's actor_kafedra_id=None -- both
        # set_submission_access and list_teachers used to read a bare `None`
        # as "unrestricted", letting an unassigned manager see/toggle every
        # kafedra's teachers instead of none. It now gets the same safe-deny
        # as any other out-of-scope manager.
        kafedra = departments.add(self.admin, "Tayinlanmagan Kafedrasi " + uuid.uuid4().hex[:8],
                                  "tk2-" + uuid.uuid4().hex[:8])
        assigned = manage.create_user(self.admin, "corpus.assigned." + uuid.uuid4().hex[:8],
                                      secrets.token_urlsafe(24), role="ustoz")
        with persistence.database(self.admin) as conn:
            conn.execute("UPDATE antiplagiat.users SET kafedra_id=%s WHERE id=%s", (kafedra, assigned))

        empty = self.payload(self.list_teachers_as("kafedra_mudiri", self.manager_id, kafedra_id=None))
        self.assertEqual(empty["items"], [])

        with self.assertRaises(persistence.ServiceError) as raised:
            self.set_access_as("kafedra_mudiri", self.manager_id, assigned, True, kafedra_id=None)
        self.assertEqual(raised.exception.status, 404)

    def test_pending_submission_is_excluded_from_search_until_approved(self):
        from backend.comparison.matching import tokenize

        base = self.unique("Dasturiy taminot sinash metodologiyasi va test holatlari "
                           "tahlili ushbu bobda keng yoritiladi")
        stored = self.payload(self.submit_as("ustoz", self.user_id, base + " qoshimcha jumla."))
        self.assertEqual(stored["review_status"], "pending")
        tokens = tokenize(base)
        found, _ = corpus.candidates(tokens)
        self.assertNotIn(stored["id"], [c["id"] for c in found])  # pending hujjat qidiruvga tushmaydi

        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "admin"}):
            approved = corpus_api.approve(Request(self.scope("POST", "/corpus/documents")), stored["id"])
        self.assertEqual(self.payload(approved)["review_status"], "approved")
        found_after, _ = corpus.candidates(tokens)
        self.assertIn(stored["id"], [c["id"] for c in found_after])  # endi foizga kiradi

        # Already approved: approving again finds nothing left pending.
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.manager_id), "role": "kafedra_mudiri"}):
            with self.assertRaises(corpus.CorpusError) as raised:
                corpus_api.approve(Request(self.scope("POST", "/corpus/documents")), stored["id"])
        self.assertEqual(raised.exception.status, 404)

    def test_rejected_submission_requires_a_reason_and_purges_its_text(self):
        text = self.unique("Alohida boshqa mavzudagi uslubiy qollanma matni tahlili")
        stored = self.payload(self.submit_as("ustoz", self.user_id, text))

        with self.assertRaises(corpus.CorpusError) as raised:
            self.reject_as("admin", self.admin_id, stored["id"], None)
        self.assertEqual(raised.exception.status, 400)
        with self.assertRaises(corpus.CorpusError) as raised_blank:
            self.reject_as("admin", self.admin_id, stored["id"], "   ")
        self.assertEqual(raised_blank.exception.status, 400)

        rejected = self.payload(self.reject_as("kafedra_mudiri", self.manager_id, stored["id"],
                                               "Ruxsat asosi yetarli emas"))
        self.assertEqual(rejected["review_status"], "rejected")
        with persistence.database(self.admin) as conn:
            row = conn.execute("SELECT status,review_status,rejection_reason,extracted_text"
                               " FROM antiplagiat.corpus_documents WHERE id=%s", (stored["id"],)).fetchone()
            chunks = conn.execute("SELECT chunk_text,chunk_text_uz_latin_v3 FROM antiplagiat.corpus_chunks"
                                  " WHERE corpus_document_id=%s", (stored["id"],)).fetchall()
        self.assertEqual(row["status"], "withdrawn")
        self.assertEqual(row["review_status"], "rejected")
        self.assertEqual(row["rejection_reason"], "Ruxsat asosi yetarli emas")
        self.assertIsNone(row["extracted_text"])  # rad etilgan hujjat matni saqlanmaydi
        self.assertTrue(all(c["chunk_text"] == "" and c["chunk_text_uz_latin_v3"] == "" for c in chunks))

        # Already rejected: nothing left pending to reject again.
        with self.assertRaises(corpus.CorpusError) as raised_again:
            self.reject_as("admin", self.admin_id, stored["id"], "ikkinchi urinish")
        self.assertEqual(raised_again.exception.status, 404)

    def test_teacher_sees_only_own_submissions(self):
        other_id = manage.create_user(self.admin, "corpus.other." + uuid.uuid4().hex[:8],
                                      secrets.token_urlsafe(24))
        mine = self.payload(self.submit_as("ustoz", self.user_id,
            self.unique("Mening ozim yuklagan maqola matni namunasi")))
        theirs = self.payload(self.submit_as("ustoz", other_id,
            self.unique("Boshqa foydalanuvchi yuklagan maqola matni namunasi")))
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.user_id), "role": "ustoz",
                                       "can_submit_to_corpus": True}):
            response = corpus_api.my_submissions(Request(self.scope("GET", "/corpus/submissions")))
        ids = [item["id"] for item in self.payload(response)["items"]]
        self.assertIn(mine["id"], ids)
        self.assertNotIn(theirs["id"], ids)  # boshqa ustozning takliflarini ko'rmaydi

    def test_admin_can_view_submission_detail_including_text_teacher_cannot(self):
        text = self.unique("Yana boshqa mustaqil matn moderatsiya korinishi uchun")
        stored = self.payload(self.submit_as("ustoz", self.user_id, text))
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "admin"}):
            response = corpus_api.detail(Request(self.scope("GET", f"/corpus/documents/{stored['id']}")),
                                         stored["id"])
        detail = self.payload(response)
        self.assertEqual(detail["review_status"], "pending")
        self.assertEqual(detail["extracted_text"], text)
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.user_id), "role": "ustoz"}):
            with self.assertRaises(persistence.ServiceError) as raised:
                corpus_api.detail(Request(self.scope("GET", f"/corpus/documents/{stored['id']}")), stored["id"])
        self.assertEqual(raised.exception.status, 403)

    def cancel_as(self, role, user_id, document_id):
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(user_id), "role": role, "can_submit_to_corpus": True}):
            return corpus_api.cancel_submission(
                Request(self.scope("POST", f"/corpus/submissions/{document_id}/cancel")), document_id)

    def test_teacher_can_cancel_own_pending_submission(self):
        stored = self.payload(self.submit_as("ustoz", self.user_id,
            self.unique("Bekor qilinadigan taklifning matni namunasi")))
        cancelled = self.payload(self.cancel_as("ustoz", self.user_id, stored["id"]))
        self.assertEqual(cancelled["status"], "withdrawn")
        with persistence.database(self.admin) as conn:
            row = conn.execute("SELECT status,extracted_text FROM antiplagiat.corpus_documents WHERE id=%s",
                               (stored["id"],)).fetchone()
        self.assertEqual(row["status"], "withdrawn")
        self.assertIsNone(row["extracted_text"])

    def test_teacher_cannot_cancel_another_teachers_pending_submission(self):
        other_id = manage.create_user(self.admin, "corpus.cancel.other." + uuid.uuid4().hex[:8],
                                      secrets.token_urlsafe(24))
        stored = self.payload(self.submit_as("ustoz", self.user_id,
            self.unique("Boshqa ustozga tegishli taklif matni namunasi")))
        with self.assertRaises(corpus.CorpusError) as raised:
            self.cancel_as("ustoz", other_id, stored["id"])
        self.assertEqual(raised.exception.status, 404)

    def test_teacher_cannot_cancel_an_already_reviewed_submission(self):
        stored = self.payload(self.submit_as("ustoz", self.user_id,
            self.unique("Allaqachon korib chiqilgan taklif matni namunasi")))
        with patch.object(corpus_api.auth, "require_user",
                          return_value={"id": str(self.admin_id), "role": "admin"}):
            corpus_api.approve(Request(self.scope("POST", "/corpus/documents")), stored["id"])
        with self.assertRaises(corpus.CorpusError) as raised:
            self.cancel_as("ustoz", self.user_id, stored["id"])
        self.assertEqual(raised.exception.status, 404)


class CorpusSimilarityAndEditTests(CorpusFixture, unittest.TestCase):
    """New ask: flag a near-duplicate corpus submission within the SAME
    kafedra (two teachers of the same subject separately uploading the same
    material), and let a corpus manager edit an already-stored document's
    metadata without withdrawing and re-uploading it.
    """

    def setUp(self):
        super().setUp()
        self.kafedra = departments.add(self.admin, "Oxshashlik Kafedrasi " + uuid.uuid4().hex[:8],
                                       "ox-" + uuid.uuid4().hex[:8])

    def payload(self, response):
        return json.loads(bytes(response.body))

    def test_find_similar_flags_a_near_duplicate_in_the_same_kafedra_only(self):
        shared = self.unique(UZ + " " + UZ + " " + EN)
        first = self.add(shared, "birinchi-" + uuid.uuid4().hex[:8], kafedra_id=self.kafedra)
        second = self.add(shared + " qo'shimcha jumla ikkinchi ustoz tomonidan", "ikkinchi-" + uuid.uuid4().hex[:8],
                          kafedra_id=self.kafedra)

        similar = corpus.find_similar(second["id"])
        self.assertEqual(len(similar), 1)
        self.assertEqual(similar[0]["id"], first["id"])
        self.assertGreaterEqual(similar[0]["coverage_percent"], corpus.DUPLICATE_COVERAGE_THRESHOLD)
        self.assertEqual(similar[0]["uploaded_by_username"], "corpus.admin")
        # Symmetric: the first document (reviewed second here) also sees it.
        self.assertEqual([s["id"] for s in corpus.find_similar(first["id"])], [second["id"]])

        # Same material, but a DIFFERENT kafedra -- never flagged as similar
        # across kafedras, same boundary manager_scope() enforces for browsing.
        other_kafedra = departments.add(self.admin, "Boshqa Oxshashlik " + uuid.uuid4().hex[:8],
                                        "box-" + uuid.uuid4().hex[:8])
        third = self.add(shared + " boshqa kafedra uchun unikal qoshimcha", "uchinchi-" + uuid.uuid4().hex[:8],
                         kafedra_id=other_kafedra)
        self.assertEqual(corpus.find_similar(third["id"]), [])

        # An unrelated document in the same kafedra is never flagged.
        unrelated = self.add(self.unique(UNRELATED), "tortinchi-" + uuid.uuid4().hex[:8], kafedra_id=self.kafedra)
        self.assertEqual(corpus.find_similar(unrelated["id"]), [])

    def test_find_similar_returns_empty_for_a_withdrawn_or_unknown_document(self):
        stored = self.add(self.unique(UZ), "withdrawn-" + uuid.uuid4().hex[:8], kafedra_id=self.kafedra)
        corpus.withdraw(stored["id"])
        self.assertEqual(corpus.find_similar(stored["id"]), [])
        self.assertEqual(corpus.find_similar(uuid.uuid4()), [])

    def test_find_similar_survives_common_word_noise_from_unrelated_documents(self):
        # Regression: live manual testing against the real dev corpus found that
        # a genuine near-duplicate pair could rank BELOW a pile of unrelated
        # documents in retrieval -- those documents shared only common, generic
        # academic filler words with the query, but enough of them (each
        # matching several query windows) to outscore the true duplicate's
        # narrower, more specific overlap on raw ts_rank. SIMILARITY_CANDIDATES
        # must stay wide enough, for a single kafedra's candidate pool, to still
        # surface the real duplicate through that kind of noise.
        # Long enough per document (many repeats) to build up many overlapping
        # chunks -- real "amaliyot hisoboti" student reports ran to thousands of
        # tokens and hundreds of chunks, each contributing to the SUM of
        # ts_rank across a document's chunks; a single short noise document
        # cannot reproduce that accumulation.
        noise_sentence = ("Ushbu ishda tadqiqot natijalari tahlil qilinadi va xulosalar "
                          "keltiriladi ilmiy jihatdan asoslangan holda yoritiladi. ")
        for i in range(15):
            noise_text = self.unique(noise_sentence * 30) + f" individual mavzu raqami {i}"
            self.add(noise_text, f"shovqin-{i}-" + uuid.uuid4().hex[:8], kafedra_id=self.kafedra)

        shared = self.unique(UZ + " " + UZ + " " + EN)
        first = self.add(shared, "signal-birinchi-" + uuid.uuid4().hex[:8], kafedra_id=self.kafedra)
        second = self.add(shared + " qo'shimcha jumla ikkinchi ustoz tomonidan",
                          "signal-ikkinchi-" + uuid.uuid4().hex[:8], kafedra_id=self.kafedra)

        similar = corpus.find_similar(second["id"])
        self.assertEqual([s["id"] for s in similar], [first["id"]])

    def update_as(self, manager, document_id, metadata):
        with patch.object(corpus_api.auth, "require_corpus_manager", return_value=manager):
            return asyncio.run(corpus_api.update(Request(
                {"type": "http", "method": "POST", "scheme": "http", "path": f"/corpus/documents/{document_id}",
                 "query_string": b"", "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 10), "headers": []},
                _body_receiver(json.dumps(metadata).encode())), document_id))

    def test_corpus_manager_can_edit_metadata_fields(self):
        stored = self.add(self.unique(UZ), "edit-me-" + uuid.uuid4().hex[:8], kafedra_id=self.kafedra)
        manager = {"id": str(self.admin_id), "role": "admin"}
        updated = self.payload(self.update_as(manager, stored["id"], {
            "title": "Yangilangan sarlavha", "author_display": "Yangi Muallif", "doc_type": "maqola",
            "year": 2025, "language_hint": "ru", "source_note": "tahrirlangan"}))
        self.assertEqual(updated["title"], "Yangilangan sarlavha")
        with persistence.database(self.admin) as conn:
            row = conn.execute(
                "SELECT title,author_display,doc_type,year,language_hint,source_note,permission_basis,"
                "visibility,kafedra_id,content_sha256 FROM antiplagiat.corpus_documents WHERE id=%s",
                (stored["id"],)).fetchone()
        self.assertEqual(row["title"], "Yangilangan sarlavha")
        self.assertEqual(row["doc_type"], "maqola")
        # Never touched by an edit: visibility, the permission boundary, and the
        # content itself (permission_basis/visibility are also enforced
        # immutable at the DB level -- see migration 002's guard_corpus_document()
        # trigger and the absence of a visibility UPDATE grant).
        self.assertEqual(row["visibility"], "excerpt")
        self.assertEqual(row["permission_basis"], "Sintetik sinov uchun akademiya ruxsati")
        self.assertEqual(str(row["kafedra_id"]), str(self.kafedra))

    def test_edit_rejects_invalid_metadata_and_is_kafedra_scoped(self):
        stored = self.add(self.unique(UZ), "edit-invalid-" + uuid.uuid4().hex[:8], kafedra_id=self.kafedra)
        admin = {"id": str(self.admin_id), "role": "admin"}
        with self.assertRaises(corpus.CorpusError) as raised:
            self.update_as(admin, stored["id"], {"title": "", "doc_type": "bmi"})
        self.assertEqual(raised.exception.status, 400)

        other_kafedra = departments.add(self.admin, "Tahrir Begona Kafedra " + uuid.uuid4().hex[:8],
                                        "teb-" + uuid.uuid4().hex[:8])
        outside_manager = {"id": str(self.manager_id), "role": "kafedra_mudiri", "kafedra_id": other_kafedra}
        with self.assertRaises(corpus.CorpusError) as raised:
            self.update_as(outside_manager, stored["id"], {"title": "Boshqa", "doc_type": "bmi"})
        self.assertEqual(raised.exception.status, 404)


def _body_receiver(body):
    sent = False

    async def receive():
        nonlocal sent
        if sent:
            return {"type": "http.disconnect"}
        sent = True
        return {"type": "http.request", "body": body, "more_body": False}
    return receive


if __name__ == "__main__":
    unittest.main()
