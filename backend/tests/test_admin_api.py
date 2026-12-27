"""Admin panel -- roles-phase1 3-bosqich (docs/decisions.md Sect.20). These
tests call backend/admin_api.py's endpoints directly, with config=None always
(exactly like the real app), inside runtime_environment() -- proving the new
antiplagiat_app grants (not just the privileged migration account) actually
let these actions succeed.
"""
import asyncio
import json
import secrets
import unittest
import uuid
from unittest.mock import patch

from starlette.requests import Request

from backend import admin_api, auth, manage
from backend.persistence import ServiceError
from backend.tests.postgres_fixture import isolated_postgres, runtime_environment
from backend.tests.test_auth import request as bare_request

CLUSTER = {}


def setUpModule():
    """One owned disposable cluster for the whole module."""
    CLUSTER["handle"] = isolated_postgres()
    CLUSTER["admin"], CLUSTER["runtime"] = CLUSTER["handle"].__enter__()
    manage.migrate(CLUSTER["admin"])
    # A real row, not a bare uuid4 -- rate_limit_counters.user_id has a FK
    # onto users(id), so admin_api's rate_limit.enforce(admin["id"], ...)
    # needs an admin account that actually exists.
    CLUSTER["admin_id"] = manage.create_user(CLUSTER["admin"], "admin.panel.admin",
                                             secrets.token_urlsafe(24), role="admin")
    CLUSTER["super_admin_id"] = manage.create_user(CLUSTER["admin"], "admin.panel.super",
                                                    secrets.token_urlsafe(24), role="super_admin")


def tearDownModule():
    CLUSTER["handle"].__exit__(None, None, None)


class AdminApiTests(unittest.TestCase):
    def setUp(self):
        self.admin_user = {"id": str(CLUSTER["admin_id"]), "role": "admin"}
        self.patcher = patch.object(admin_api.auth, "require_admin", return_value=self.admin_user)
        self.patcher.start()
        self.addCleanup(self.patcher.stop)
        # This suite shares one admin_id across ~30 tests inside a single
        # process run; "admin" rate-limiting itself is already covered,
        # scope-agnostically, by test_corpus_integration.py's RateLimitTests
        # (which exercises rate_limit.enforce() directly). Without this, the
        # real DB-backed limiter -- keyed to a fixed calendar minute, see
        # backend/rate_limit.py -- makes this module's pass/fail depend on
        # how its ~30-40 admin-scope calls happen to land across a minute
        # boundary, not on the behavior under test.
        self.rate_limit_patcher = patch.object(admin_api.rate_limit, "enforce", return_value=None)
        self.rate_limit_patcher.start()
        self.addCleanup(self.rate_limit_patcher.stop)
        self.runtime = runtime_environment(CLUSTER["runtime"])
        self.runtime.__enter__()
        self.addCleanup(self.runtime.__exit__, None, None, None)

    def unique(self, prefix):
        return f"{prefix}.{uuid.uuid4().hex[:8]}"

    def scope(self, method, path):
        return {"type": "http", "method": method, "scheme": "http", "path": path,
                "query_string": b"", "server": ("127.0.0.1", 8000), "client": ("127.0.0.1", 10),
                "headers": [(b"x-antiplagiat-local", b"1"), (b"content-type", b"application/json")]}

    def get(self, path):
        return Request(self.scope("GET", path))

    def post(self, path, body):
        payload = json.dumps(body).encode()
        sent = False

        async def receive():
            nonlocal sent
            if sent:
                return {"type": "http.disconnect"}
            sent = True
            return {"type": "http.request", "body": payload, "more_body": False}

        return Request(self.scope("POST", path), receive)

    def payload(self, response):
        return json.loads(bytes(response.body))

    def create_account(self, username, password, role):
        return asyncio.run(admin_api.create_account(self.post("/admin/users", {
            "username": username, "password": password, "role": role})))

    def set_role(self, user_id, role):
        return asyncio.run(admin_api.set_role(self.post(f"/admin/users/{user_id}/role", {"role": role}), user_id))

    def set_kafedra(self, user_id, qisqa_kodi):
        return asyncio.run(admin_api.set_kafedra(
            self.post(f"/admin/users/{user_id}/kafedra", {"qisqa_kodi": qisqa_kodi}), user_id))

    def set_enabled(self, user_id, enabled):
        return asyncio.run(admin_api.set_enabled(
            self.post(f"/admin/users/{user_id}/enabled", {"enabled": enabled}), user_id))

    def create_kafedra(self, nomi, qisqa_kodi):
        return asyncio.run(admin_api.create_kafedra(self.post("/admin/kafedra", {
            "nomi": nomi, "qisqa_kodi": qisqa_kodi})))

    def update_kafedra(self, kafedra_id, nomi, qisqa_kodi):
        return asyncio.run(admin_api.update_kafedra(
            self.post(f"/admin/kafedra/{kafedra_id}", {"nomi": nomi, "qisqa_kodi": qisqa_kodi}), kafedra_id))

    def create_fan(self, nomi, qisqa_kodi):
        return asyncio.run(admin_api.create_fan(self.post("/admin/fan", {
            "nomi": nomi, "qisqa_kodi": qisqa_kodi})))

    def update_fan(self, fan_id, nomi, qisqa_kodi):
        return asyncio.run(admin_api.update_fan(
            self.post(f"/admin/fan/{fan_id}", {"nomi": nomi, "qisqa_kodi": qisqa_kodi}), fan_id))

    def translate(self, text):
        return asyncio.run(admin_api.translate(self.post("/admin/translate", {"text": text})))

    def reset_password(self, user_id, password):
        return asyncio.run(admin_api.reset_password(
            self.post(f"/admin/users/{user_id}/password", {"password": password}), user_id))

    # --- users ---

    def test_search_returns_matching_accounts_without_password_hash(self):
        username = self.unique("search-target")
        self.create_account(username, secrets.token_urlsafe(24), "talaba")
        response = admin_api.search_users(self.get("/admin/users"), q=username)
        items = self.payload(response)["items"]
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["username"], username)
        self.assertNotIn("password_hash", items[0])

    def test_create_account_rejects_super_admin_role(self):
        with self.assertRaises(ServiceError) as raised:
            self.create_account(self.unique("wannabe"), secrets.token_urlsafe(24), "super_admin")
        self.assertEqual(raised.exception.status, 400)

    def test_create_account_rejects_weak_password(self):
        with self.assertRaises(ServiceError) as raised:
            self.create_account(self.unique("weakpass"), "1" * manage.MIN_PASSWORD_CHARS, "talaba")
        self.assertEqual(raised.exception.status, 400)

    def test_duplicate_username_is_a_clean_409_not_a_500(self):
        username = self.unique("dupe")
        self.create_account(username, secrets.token_urlsafe(24), "talaba")
        with self.assertRaises(ServiceError) as raised:
            self.create_account(username, secrets.token_urlsafe(24), "talaba")
        self.assertEqual(raised.exception.status, 409)

    def test_created_account_can_actually_log_in(self):
        username, password = self.unique("login-check"), secrets.token_urlsafe(24)
        self.create_account(username, password, "talaba")
        token, user = auth.login(username, password)
        self.assertTrue(token)
        self.assertEqual(user["username"], username)

    def test_role_assignment_rejects_super_admin_and_unknown_roles(self):
        created = self.payload(self.create_account(self.unique("roletarget"), secrets.token_urlsafe(24), "talaba"))
        for bad_role in ("super_admin", "bogus"):
            with self.subTest(role=bad_role), self.assertRaises(ServiceError) as raised:
                self.set_role(created["id"], bad_role)
            self.assertEqual(raised.exception.status, 400)

    def test_role_assignment_updates_an_existing_account(self):
        created = self.payload(self.create_account(self.unique("promote"), secrets.token_urlsafe(24), "talaba"))
        updated = self.payload(self.set_role(created["id"], "ustoz"))
        self.assertEqual(updated["role"], "ustoz")

    def test_disabling_an_account_blocks_its_next_login(self):
        username, password = self.unique("disable-target"), secrets.token_urlsafe(24)
        created = self.payload(self.create_account(username, password, "talaba"))
        auth.login(username, password)  # proves the account works before disabling it
        disabled = self.payload(self.set_enabled(created["id"], False))
        self.assertFalse(disabled["enabled"])
        with self.assertRaises(ServiceError) as raised:
            auth.login(username, password)
        self.assertEqual(raised.exception.status, 401)

    def test_re_enabling_restores_login(self):
        username, password = self.unique("re-enable-target"), secrets.token_urlsafe(24)
        created = self.payload(self.create_account(username, password, "talaba"))
        self.set_enabled(created["id"], False)
        enabled = self.payload(self.set_enabled(created["id"], True))
        self.assertTrue(enabled["enabled"])
        token, _ = auth.login(username, password)
        self.assertTrue(token)

    def test_admin_cannot_disable_their_own_account(self):
        with self.assertRaises(ServiceError) as raised:
            self.set_enabled(CLUSTER["admin_id"], False)
        self.assertEqual(raised.exception.status, 400)

    def test_set_enabled_rejects_unknown_user(self):
        with self.assertRaises(ServiceError) as raised:
            self.set_enabled(uuid.uuid4(), False)
        self.assertEqual(raised.exception.status, 404)

    def test_set_enabled_refuses_a_super_admin_target(self):
        # devlog/2026-12-22.md: an ordinary admin could disable a
        # super_admin's account through this same path -- only manage.py's
        # CLI (privileged DB password) may touch a super_admin account.
        user_id = manage.create_user(None, self.unique("untouchable"), secrets.token_urlsafe(24), "super_admin")
        with self.assertRaises(ServiceError) as raised:
            self.set_enabled(user_id, False)
        self.assertEqual(raised.exception.status, 404)

    # --- kafedra ---

    def test_kafedra_create_and_list_roundtrip(self):
        nomi, qisqa_kodi = self.unique("Yangi Kafedra"), self.unique("yk")
        created = self.payload(self.create_kafedra(nomi, qisqa_kodi))
        listed = self.payload(admin_api.list_kafedra(self.get("/admin/kafedra")))["items"]
        self.assertIn(created["id"], [row["id"] for row in listed])
        self.assertIn(qisqa_kodi, [row["qisqa_kodi"] for row in listed])

    def test_kafedra_create_rejects_duplicate_qisqa_kodi(self):
        qisqa_kodi = self.unique("dup-kafedra")
        self.create_kafedra(self.unique("Kafedra Bir"), qisqa_kodi)
        with self.assertRaises(ServiceError) as raised:
            self.create_kafedra(self.unique("Kafedra Ikki"), qisqa_kodi)
        self.assertEqual(raised.exception.status, 409)

    def test_kafedra_update_renames_and_recodes(self):
        created = self.payload(self.create_kafedra(self.unique("Eski Kafedra"), self.unique("eski")))
        new_nomi, new_kodi = self.unique("Yangilangan Kafedra"), self.unique("yangi")
        updated = self.payload(self.update_kafedra(created["id"], new_nomi, new_kodi))
        self.assertEqual(updated["nomi"]["uz"], new_nomi)
        listed = self.payload(admin_api.list_kafedra(self.get("/admin/kafedra")))["items"]
        self.assertIn(new_kodi, [row["qisqa_kodi"] for row in listed])

    def test_kafedra_update_rejects_duplicate_qisqa_kodi(self):
        taken = self.unique("taken-kafedra")
        self.create_kafedra(self.unique("Band Kafedra"), taken)
        created = self.payload(self.create_kafedra(self.unique("O‘zgaruvchi Kafedra"), self.unique("ozg")))
        with self.assertRaises(ServiceError) as raised:
            self.update_kafedra(created["id"], created["nomi"]["uz"], taken)
        self.assertEqual(raised.exception.status, 409)

    def test_kafedra_update_rejects_unknown_id(self):
        with self.assertRaises(ServiceError) as raised:
            self.update_kafedra(str(uuid.uuid4()), self.unique("Yo‘q Kafedra"), self.unique("yoq"))
        self.assertEqual(raised.exception.status, 404)

    # --- fan + kafedra/fan translation ---

    def test_kafedra_create_returns_nomi_as_a_locale_object_with_translations_unset(self):
        created = self.payload(self.create_kafedra(self.unique("Nomi Obyekt"), self.unique("no")))
        self.assertEqual(created["nomi"], {"uz": created["nomi"]["uz"], "ru": None, "en": None, "ar": None})

    def test_fan_create_and_list_roundtrip(self):
        nomi, qisqa_kodi = self.unique("Yangi Fan"), self.unique("yf")
        created = self.payload(self.create_fan(nomi, qisqa_kodi))
        self.assertEqual(created["nomi"], {"uz": nomi, "ru": None, "en": None, "ar": None})
        listed = self.payload(admin_api.list_fan(self.get("/admin/fan")))["items"]
        self.assertIn(created["id"], [row["id"] for row in listed])
        self.assertIn(qisqa_kodi, [row["qisqa_kodi"] for row in listed])

    def test_fan_create_rejects_duplicate_qisqa_kodi(self):
        qisqa_kodi = self.unique("dup-fan")
        self.create_fan(self.unique("Fan Bir"), qisqa_kodi)
        with self.assertRaises(ServiceError) as raised:
            self.create_fan(self.unique("Fan Ikki"), qisqa_kodi)
        self.assertEqual(raised.exception.status, 409)

    def test_fan_update_renames_and_recodes(self):
        created = self.payload(self.create_fan(self.unique("Eski Fan"), self.unique("eski-fan")))
        new_nomi, new_kodi = self.unique("Yangilangan Fan"), self.unique("yangi-fan")
        updated = self.payload(self.update_fan(created["id"], new_nomi, new_kodi))
        self.assertEqual(updated["nomi"]["uz"], new_nomi)
        listed = self.payload(admin_api.list_fan(self.get("/admin/fan")))["items"]
        self.assertIn(new_kodi, [row["qisqa_kodi"] for row in listed])

    def test_fan_update_rejects_duplicate_qisqa_kodi(self):
        taken = self.unique("taken-fan")
        self.create_fan(self.unique("Band Fan"), taken)
        created = self.payload(self.create_fan(self.unique("O‘zgaruvchi Fan"), self.unique("ozg-fan")))
        with self.assertRaises(ServiceError) as raised:
            self.update_fan(created["id"], created["nomi"]["uz"], taken)
        self.assertEqual(raised.exception.status, 409)

    def test_fan_update_rejects_unknown_id(self):
        with self.assertRaises(ServiceError) as raised:
            self.update_fan(str(uuid.uuid4()), self.unique("Yo‘q Fan"), self.unique("yoq-fan"))
        self.assertEqual(raised.exception.status, 404)

    def test_translate_returns_ru_en_ar_from_deepl(self):
        with patch.object(admin_api.translation, "translate_name",
                          return_value={"ru": "Информатика", "en": "Computer science", "ar": "علوم الحاسوب"}):
            result = self.payload(self.translate("Informatika"))
        self.assertEqual(result, {"ru": "Информатика", "en": "Computer science", "ar": "علوم الحاسوب"})

    def test_translate_rejects_blank_text(self):
        with self.assertRaises(ServiceError) as raised:
            self.translate("   ")
        self.assertEqual(raised.exception.status, 400)

    def test_translate_propagates_service_unavailable_from_deepl(self):
        with patch.object(admin_api.translation, "translate_name",
                          side_effect=ServiceError("translation_unavailable", "down", 503)):
            with self.assertRaises(ServiceError) as raised:
                self.translate("Informatika")
        self.assertEqual(raised.exception.status, 503)

    def test_kafedra_assignment_sets_and_clears(self):
        qisqa_kodi = self.unique("assign-kafedra")
        self.create_kafedra(self.unique("Biriktirish Kafedrasi"), qisqa_kodi)
        created = self.payload(self.create_account(self.unique("assignee"), secrets.token_urlsafe(24), "talaba"))

        assigned = self.payload(self.set_kafedra(created["id"], qisqa_kodi))
        self.assertIsNotNone(assigned["kafedra_id"])

        cleared = self.payload(self.set_kafedra(created["id"], None))
        self.assertIsNone(cleared["kafedra_id"])

    def test_kafedra_assignment_rejects_unknown_code(self):
        created = self.payload(self.create_account(self.unique("badcode"), secrets.token_urlsafe(24), "talaba"))
        with self.assertRaises(ServiceError) as raised:
            self.set_kafedra(created["id"], "no-such-code-" + uuid.uuid4().hex[:8])
        self.assertEqual(raised.exception.status, 404)

    # --- password reset (admin resetting ANOTHER account's forgotten password) ---
    #
    # Only the reset itself goes through the real admin_api endpoint (proving
    # the route + runtime DB grant actually work, this module's whole point);
    # every test here creates its account with manage.create_user() directly
    # (the exact same insert admin_api.create_account() itself makes, minus
    # the HTTP layer) rather than through self.create_account(), and every
    # test but the happy path below calls auth.admin_reset_password()
    # directly too. Both skip only the rate_limit.enforce() side effect --
    # this class's tests all share one real CLUSTER["admin_id"] and its
    # "admin" rate-limit budget (30/min, backend/rate_limit.py), which the
    # rest of this class's endpoint-routed calls already spend in full.

    def test_reset_password_logs_in_with_new_password_only(self):
        username, old_password = self.unique("forgot-password"), secrets.token_urlsafe(24)
        user_id = manage.create_user(None, username, old_password, "talaba")
        new_password = secrets.token_urlsafe(24)
        reset = self.payload(self.reset_password(user_id, new_password))
        self.assertEqual(reset["username"], username)
        new_token, _ = auth.login(username, new_password)
        self.assertTrue(new_token)
        with self.assertRaises(ServiceError) as raised:
            auth.login(username, old_password)
        self.assertEqual(raised.exception.status, 401)

    def test_reset_password_invalidates_every_existing_session(self):
        username, old_password = self.unique("reset-sessions"), secrets.token_urlsafe(24)
        user_id = manage.create_user(None, username, old_password, "talaba")
        token_a, _ = auth.login(username, old_password)
        token_b, _ = auth.login(username, old_password)
        auth.admin_reset_password(user_id, secrets.token_urlsafe(24), CLUSTER["admin_id"])
        for dead_token in (token_a, token_b):
            with self.subTest(token=dead_token), self.assertRaises(ServiceError) as raised:
                auth.require_user(bare_request(cookie=dead_token))
            self.assertEqual(raised.exception.status, 401)

    def test_reset_password_rejects_weak_password(self):
        user_id = manage.create_user(None, self.unique("weak-reset"), secrets.token_urlsafe(24), "talaba")
        with self.assertRaises(ServiceError) as raised:
            auth.admin_reset_password(user_id, "1" * manage.MIN_PASSWORD_CHARS, CLUSTER["admin_id"])
        self.assertEqual(raised.exception.status, 400)

    def test_reset_password_rejects_unknown_user(self):
        with self.assertRaises(ServiceError) as raised:
            auth.admin_reset_password(uuid.uuid4(), secrets.token_urlsafe(24), CLUSTER["admin_id"])
        self.assertEqual(raised.exception.status, 404)

    def test_reset_password_refuses_a_super_admin_target(self):
        # devlog/2026-12-22.md: an ordinary admin could reset a super_admin's
        # password (admin_reset_password() never looked at the target's own
        # role) and then sign in as them -- only manage.py's CLI (privileged
        # DB password) may touch a super_admin account.
        username, password = self.unique("untouchable-pw"), secrets.token_urlsafe(24)
        user_id = manage.create_user(None, username, password, "super_admin")
        with self.assertRaises(ServiceError) as raised:
            auth.admin_reset_password(user_id, secrets.token_urlsafe(24), CLUSTER["admin_id"])
        self.assertEqual(raised.exception.status, 404)
        # and the real password still works -- the refusal above didn't
        # partially apply before raising.
        token, _ = auth.login(username, password)
        self.assertTrue(token)


class SuperAdminOversightTests(AdminApiTests):
    """super_admin oversight pass (docs/decisions.md): closing the
    set_role/set_kafedra super_admin-target bypass, making the "admin" tier
    itself super_admin-exclusive to create/promote/demote, the new
    metrics/sessions/audit endpoints, and the audit trail those and the
    existing mutations now write to.
    """

    def as_super_admin(self):
        return patch.object(admin_api.auth, "require_admin",
                            return_value={"id": str(CLUSTER["super_admin_id"]), "role": "super_admin"})

    # --- set_role / set_kafedra: super_admin target is out of reach ---

    def test_role_change_refuses_a_super_admin_target(self):
        username, password = self.unique("role-untouchable"), secrets.token_urlsafe(24)
        user_id = manage.create_user(None, username, password, "super_admin")
        with self.assertRaises(ServiceError) as raised:
            self.set_role(user_id, "talaba")
        self.assertEqual(raised.exception.status, 404)

    def test_kafedra_change_refuses_a_super_admin_target(self):
        username, password = self.unique("kafedra-untouchable"), secrets.token_urlsafe(24)
        user_id = manage.create_user(None, username, password, "super_admin")
        with self.assertRaises(ServiceError) as raised:
            self.set_kafedra(user_id, None)
        self.assertEqual(raised.exception.status, 404)

    # --- the "admin" tier itself is super_admin-exclusive ---

    def test_plain_admin_cannot_create_an_admin_account(self):
        with self.assertRaises(ServiceError) as raised:
            self.create_account(self.unique("wannabe-admin"), secrets.token_urlsafe(24), "admin")
        self.assertEqual(raised.exception.status, 403)

    def test_super_admin_can_create_an_admin_account(self):
        username = self.unique("new-admin")
        with self.as_super_admin():
            created = self.payload(self.create_account(username, secrets.token_urlsafe(24), "admin"))
        self.assertEqual(created["role"], "admin")

    def test_plain_admin_cannot_promote_to_admin(self):
        user_id = manage.create_user(None, self.unique("promotable"), secrets.token_urlsafe(24), "talaba")
        with self.assertRaises(ServiceError) as raised:
            self.set_role(user_id, "admin")
        self.assertEqual(raised.exception.status, 403)

    def test_plain_admin_cannot_demote_an_existing_admin(self):
        user_id = manage.create_user(None, self.unique("sibling-admin"), secrets.token_urlsafe(24), "admin")
        with self.assertRaises(ServiceError) as raised:
            self.set_role(user_id, "talaba")
        self.assertEqual(raised.exception.status, 403)

    def test_super_admin_can_promote_and_demote_admin_tier(self):
        user_id = manage.create_user(None, self.unique("flexible"), secrets.token_urlsafe(24), "talaba")
        with self.as_super_admin():
            promoted = self.payload(self.set_role(user_id, "admin"))
            self.assertEqual(promoted["role"], "admin")
            demoted = self.payload(self.set_role(user_id, "ustoz"))
        self.assertEqual(demoted["role"], "ustoz")

    # --- new super_admin-only endpoints ---

    def metrics(self):
        return admin_api.metrics(self.get("/admin/metrics"))

    def sessions(self, page=1):
        return admin_api.sessions(self.get("/admin/sessions"), page)

    def audit(self, page=1):
        return admin_api.audit(self.get("/admin/audit"), page)

    def test_plain_admin_is_refused_the_oversight_endpoints(self):
        with patch.object(auth, "require_user", return_value={"id": CLUSTER["admin_id"], "role": "admin"}):
            for call in (self.metrics, self.sessions, self.audit):
                with self.subTest(call=call.__name__), self.assertRaises(ServiceError) as raised:
                    call()
                self.assertEqual(raised.exception.status, 403)

    def test_super_admin_sees_metrics_sessions_and_audit(self):
        with patch.object(auth, "require_user",
                          return_value={"id": CLUSTER["super_admin_id"], "role": "super_admin"}):
            metrics = self.payload(self.metrics())
            self.assertIn("users_by_role", metrics)
            self.assertIn("active_sessions", metrics)

            username, password = self.unique("session-visibility"), secrets.token_urlsafe(24)
            manage.create_user(None, username, password, "talaba")
            auth.login(username, password, ip_address="203.0.113.5", user_agent="pytest-agent/1.0")
            sessions = self.payload(self.sessions())
            self.assertTrue(any(item["username"] == username and item["ip_address"] == "203.0.113.5"
                                and item["user_agent"] == "pytest-agent/1.0" for item in sessions["items"]))

            user_id = manage.create_user(None, self.unique("audited"), secrets.token_urlsafe(24), "talaba")
        with self.as_super_admin():
            self.set_role(user_id, "ustoz")
        with patch.object(auth, "require_user",
                          return_value={"id": CLUSTER["super_admin_id"], "role": "super_admin"}):
            audit_log = self.payload(self.audit())
        self.assertTrue(any(entry["action"] == "set_role" and entry["target_username"] is not None
                            for entry in audit_log["items"]))


if __name__ == "__main__":
    unittest.main()
