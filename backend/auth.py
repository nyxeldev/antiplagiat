"""Opaque DB sessions; bounded, process-local login throttling for one worker."""
import hashlib
import re
import secrets
import threading
import time
import unicodedata
import uuid
from collections import deque
from datetime import timedelta
from urllib.parse import urlsplit

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError
from psycopg.errors import UniqueViolation
from psycopg.types.json import Jsonb

from backend.persistence import ServiceError, database

COOKIE = "antiplagiat_session"
SESSION_SECONDS = 8 * 60 * 60
# roles-phase1 (docs/decisions.md Sect.25): profil rasmi. Qayta kodlash/resize
# yo'q (Pillow ataylab qo'shilmagan) -- shu sababli qattiq, kichik hajm
# chegarasi birinchi himoya qatlami.
MAX_AVATAR_BYTES = 1024 * 1024
HASHER = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=4)
DUMMY_HASH = HASHER.hash(secrets.token_urlsafe(32))
LOGIN_LIMIT = 10
LOGIN_WINDOW = 300
login_gate = threading.BoundedSemaphore(2)


def valid_username(value):
    return isinstance(value, str) and re.fullmatch(r"[a-z0-9][a-z0-9_.-]{2,63}", value) is not None


def password_hash(password):
    return HASHER.hash(password)


def token_hash(token):
    return hashlib.sha256(token.encode("ascii")).hexdigest()


def public_deploy():
    """Opt-in gate for a real public deployment (e.g. alwaysdata), where the
    backend is reached over the internet rather than proxied from a local
    frontend dev server -- see docs/decisions.md [S29]. Unset by default, so
    local dev and the [S28] demo tunnel are unaffected.
    """
    import os
    return os.environ.get("ANTIPLAGIAT_PUBLIC_DEPLOY") == "1"


def public_origin():
    import os
    origin = os.environ.get("ANTIPLAGIAT_PUBLIC_ORIGIN", "http://127.0.0.1:3000")
    parsed = urlsplit(origin)
    allowed_hosts = None if public_deploy() else {"127.0.0.1", "localhost", "::1"}
    if (parsed.scheme not in {"http", "https"} or (allowed_hosts is not None and parsed.hostname not in allowed_hosts)
            or not parsed.hostname or parsed.username or parsed.password or parsed.path or parsed.query or parsed.fragment):
        raise ServiceError("configuration", "Lokal origin sozlamasi noto‘g‘ri.", 503)
    return origin


def tunnel_origin():
    """A second, temporary trusted Origin for a public demo tunnel (e.g.
    cloudflared) in front of the frontend dev server -- see docs/decisions.md
    [S28]. The backend itself is still only ever reached over loopback
    (request.url.hostname/request.client.host above are unaffected); this
    only widens which browser-sent Origin header guard() accepts. Unset by
    default -- clear ANTIPLAGIAT_PUBLIC_TUNNEL_ORIGIN once the tunnel is torn
    down, same lifecycle as the frontend's own ANTIPLAGIAT_PUBLIC_ORIGIN.
    """
    import os
    return os.environ.get("ANTIPLAGIAT_PUBLIC_TUNNEL_ORIGIN") or None


def deploy_hostname():
    import os
    return os.environ.get("ANTIPLAGIAT_BACKEND_HOSTNAME") or None


def cookie_domain():
    """Shared parent domain for the session cookie (e.g. "nyxeldev.pro"),
    needed because the frontend (antiplagiat.nyxeldev.pro) and this backend
    (antiplagiat-api.nyxeldev.pro) are different hosts -- the big-upload
    routes are now called directly from the browser (frontend/lib/client-api.ts's
    uploadApi(), see devlog/2026-12-21.md), but /auth/login itself still only
    ever goes through the frontend's own proxy, so the browser only ever sees
    a Set-Cookie response from the frontend's host. Without an explicit
    Domain attribute that cookie is locked to that one host and is never
    sent on the direct-to-backend upload calls -- every one of them then
    looks like an expired session. Unset (None, Starlette's default: a
    host-only cookie) outside public_deploy(), where frontend and backend
    share one host (the local dev server) and this does not apply.
    """
    import os
    return os.environ.get("ANTIPLAGIAT_COOKIE_DOMAIN") or None


def guard(request):
    if public_deploy():
        # Reached over the internet behind alwaysdata's own reverse proxy:
        # request.client.host is that proxy's address, never the real caller,
        # so it is not a meaningful check here (unlike LoginLimiter's peer,
        # which never trusts X-Forwarded-For either, for a different reason).
        # The backend's own hostname and the Origin/Sec-Fetch-Site checks
        # below are what carries the trust boundary in this mode.
        if request.url.hostname != deploy_hostname() or request.headers.get("x-antiplagiat-local") != "1":
            raise ServiceError("local_only", "Faqat lokal interfeys orqali foydalaning.", 403)
    elif (request.url.hostname not in {"127.0.0.1", "localhost", "::1"}
            or not request.client or request.client.host not in {"127.0.0.1", "::1"}
            or request.headers.get("x-antiplagiat-local") != "1"):
        raise ServiceError("local_only", "Faqat lokal interfeys orqali foydalaning.", 403)
    origin = request.headers.get("origin")
    if (origin and origin != public_origin() and origin != tunnel_origin()) or (request.method not in {"GET", "HEAD"} and not origin):
        raise ServiceError("origin", "So‘rov origin tekshiruvidan o‘tmadi.", 403)
    if request.headers.get("sec-fetch-site") == "cross-site":
        raise ServiceError("origin", "So‘rov origin tekshiruvidan o‘tmadi.", 403)


def login_peer(request):
    """LoginLimiter's bucket key. Under public_deploy(), request.client.host
    is always this app's own frontend's egress address for every caller
    (see guard()'s comment above) -- keying on it would put every user
    behind one shared 10-per-5-minutes bucket. frontend/lib/proxy.ts sets
    X-Antiplagiat-Client-Ip from its own inbound X-Forwarded-For (set by
    Vercel's edge, not attacker-controllable) only when public_deploy is on;
    trusting it here is no wider than the existing trust boundary guard()
    already requires for this request to have reached this far. Outside
    public_deploy the backend is only ever reached over loopback from the
    same machine's frontend dev server, so request.client.host is already
    the real caller and is used unchanged -- X-Forwarded-For itself is never
    trusted there, since in that mode it would just be an attacker-settable
    header with no proxy obligated to overwrite it.
    """
    if public_deploy():
        peer = request.headers.get("x-antiplagiat-client-ip")
        if peer:
            return peer
    return request.client.host if request.client else "unknown"


class LoginLimiter:
    def __init__(self):
        self.lock, self.attempts = threading.Lock(), {}

    def check(self, peer):
        now = time.monotonic()
        with self.lock:
            # The peer comes from the socket, never X-Forwarded-For.
            for key in list(self.attempts):
                if not self.attempts[key] or self.attempts[key][-1] <= now - LOGIN_WINDOW:
                    del self.attempts[key]
            if peer not in self.attempts and len(self.attempts) >= 1024:
                raise ServiceError("login_limit", "Kirish urinishlari ko‘p. Keyinroq urinib ko‘ring.", 429)
            entries = self.attempts.setdefault(peer, deque())
            while entries and entries[0] <= now - LOGIN_WINDOW:
                entries.popleft()
            if len(entries) >= LOGIN_LIMIT:
                raise ServiceError("login_limit", "Kirish urinishlari ko‘p. Keyinroq urinib ko‘ring.", 429)
            entries.append(now)


limiter = LoginLimiter()


def login(username, password, old_token=None, ip_address=None, user_agent=None):
    if not login_gate.acquire(blocking=False):
        raise ServiceError("login_limit", "Kirish urinishlari ko‘p. Keyinroq urinib ko‘ring.", 429)
    try:
        with database() as conn:
            row = conn.execute("SELECT id,username,password_hash,role,enabled,can_submit_to_corpus,kafedra_id"
                               " FROM antiplagiat.users WHERE username=%s", (username,)).fetchone()
        try:
            HASHER.verify(row["password_hash"] if row else DUMMY_HASH, password)
            valid = bool(row and row["enabled"])
        except (VerificationError, InvalidHashError):
            valid = False
        if not valid:
            raise ServiceError("credentials", "Login yoki parol noto‘g‘ri.", 401)
        token = secrets.token_urlsafe(32)
        with database() as conn:
            # A disabled account or password change during verification cannot sign in.
            current = conn.execute("SELECT id FROM antiplagiat.users WHERE id=%s AND enabled AND password_hash=%s",
                                   (row["id"], row["password_hash"])).fetchone()
            if not current:
                raise ServiceError("credentials", "Login yoki parol noto‘g‘ri.", 401)
            conn.execute("DELETE FROM antiplagiat.sessions WHERE expires_at <= now()")
            if old_token and re.fullmatch(r"[A-Za-z0-9_-]{43}", old_token):
                conn.execute("DELETE FROM antiplagiat.sessions WHERE token_hash=%s", (token_hash(old_token),))
            conn.execute(
                "INSERT INTO antiplagiat.sessions(token_hash,user_id,expires_at,ip_address,user_agent)"
                " VALUES (%s,%s,now()+%s,%s,%s)",
                (token_hash(token), row["id"], timedelta(seconds=SESSION_SECONDS),
                 ip_address, user_agent[:300] if user_agent else None))
        return token, {"id": str(row["id"]), "username": row["username"], "role": row["role"],
                       "can_submit_to_corpus": row["can_submit_to_corpus"],
                       "kafedra_id": str(row["kafedra_id"]) if row["kafedra_id"] else None}
    finally:
        login_gate.release()


def require_user(request):
    guard(request)
    token = request.cookies.get(COOKIE, "")
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
        raise ServiceError("unauthenticated", "Avval hisobingizga kiring.", 401)
    with database() as conn:
        row = conn.execute("SELECT u.id,u.username,u.role,u.can_submit_to_corpus,u.auto_approve_submissions,u.kafedra_id FROM antiplagiat.sessions s"
                           " JOIN antiplagiat.users u ON u.id=s.user_id"
                           " WHERE s.token_hash=%s AND s.expires_at>now() AND u.enabled", (token_hash(token),)).fetchone()
    if not row:
        raise ServiceError("unauthenticated", "Session tugagan. Qayta kiring.", 401)
    return {**row, "id": str(row["id"]), "kafedra_id": str(row["kafedra_id"]) if row["kafedra_id"] else None}


# roles-phase1 (docs/decisions.md Sect.18): besh rolli model. Eski to'rt rolli
# model (user/reviewer/corpus_manager/admin) migratsiya 008 orqali shu
# beshtaga aniq ko'chirildi. Kafedra bo'yicha QAMROV (2-faza, docs/decisions.md
# Sect.19) endi korpus hujjatlari darajasida ishlaydi -- backend/corpus.py'dagi
# manager_scope(); kafedra_mudiri endi faqat o'z kafedrasi + kafedrasiz
# ("umumiy") hujjatlarni ko'radi, admin/super_admin hamon hammasini ko'radi.
# /compare orqali solishtirish (candidates()) bundan MUSTASNO -- u hamon
# butun korpusni qidiradi, ataylab (qarang Sect.19).
ROLES = ("talaba", "ustoz", "kafedra_mudiri", "admin", "super_admin")

# kafedra_mudiri eski corpus_manager'ning o'rniga keldi; admin/super_admin
# ikkisi ham korpusni to'liq boshqaradi (super_admin faqat CLI orqali
# tayinlanadi, lekin tayinlangandan keyin admin bilan bir xil huquqga ega).
CORPUS_MANAGEMENT_ROLES = {"admin", "super_admin", "kafedra_mudiri"}
# require_admin esa shundan ham torroq -- kafedra_mudiri korpusni boshqaradi,
# lekin boshqa akkauntning taklif huquqini bera olmaydi (shu quyidagi
# ADMIN_ROLES bilan ajratiladi).
ADMIN_ROLES = {"admin", "super_admin"}
# "ustoz" roli endi alohida database roli -- eski modelda bu "user" + flag
# edi. Lekin submission huquqi hamon har bir "ustoz" akkauntining avtomatik
# huquqi EMAS -- admin uni can_submit_to_corpus flag orqali (migratsiya 006)
# alohida yoqadi/o'chiradi -- shu sababli bu konstant faqat qaysi ROL bu
# flagga ERISHISHI mumkinligini bildiradi, kim hozir unga ega ekanini emas.
TEACHER_SUBMISSION_ROLE = "ustoz"


def require_corpus_manager(request):
    # Corpus administration only; it never widens access to personal reports.
    user = require_user(request)
    if user.get("role") not in CORPUS_MANAGEMENT_ROLES:
        raise ServiceError("forbidden", "Bu amal uchun administrator yoki korpus boshqaruvchisi roli kerak.", 403)
    return user


def require_admin(request):
    # Granting/revoking another account's corpus submission access: admin
    # (yoki super_admin) only, narrower than require_corpus_manager --
    # kafedra_mudiri korpusning o'zini kuratsiya qiladi, lekin unga kimning
    # taklif kiritishini belgilay olmaydi.
    user = require_user(request)
    if user.get("role") not in ADMIN_ROLES:
        raise ServiceError("forbidden", "Bu amal uchun administrator roli kerak.", 403)
    return user


def require_super_admin(request):
    # Platform-wide oversight (metrics, every session, the admin audit log)
    # and anything touching the admin tier itself (admin_api.py's create/
    # set_role admin-tier checks) -- strictly narrower than require_admin.
    user = require_user(request)
    if user.get("role") != "super_admin":
        raise ServiceError("forbidden", "Bu amal uchun super_admin roli kerak.", 403)
    return user


def require_teacher(request):
    # The corpus submission queue only; never widens access to corpus
    # administration or another user's personal reports. admin/super_admin/
    # kafedra_mudiri pass unconditionally -- they already have their own
    # direct, unmoderated upload path and have no need for the flag. An
    # "ustoz" account needs the admin-granted can_submit_to_corpus flag;
    # every other role (talaba included) is refused.
    user = require_user(request)
    role = user.get("role")
    if role in CORPUS_MANAGEMENT_ROLES:
        return user
    if role == TEACHER_SUBMISSION_ROLE and user.get("can_submit_to_corpus"):
        return user
    raise ServiceError("forbidden", "Bu amal uchun korpusga taklif qilish huquqi kerak.", 403)


def set_corpus_submission_access(user_id, enabled, direct, actor_id, actor_kafedra_id=None, *, restricted=False, config=None):
    """Grant/revoke an "ustoz" account's right to submit to the corpus
    moderation queue (can_submit_to_corpus), and separately whether that
    teacher's submission is admitted straight away or still needs a
    moderator's review (auto_approve_submissions, see migration 014 and
    corpus_api.py's submit()). direct only ever takes effect when enabled is
    True -- turning submission access off always clears it too, so a later
    re-enable never silently inherits a stale direct-add right.

    Callers: admin/super_admin pass restricted=False (unrestricted, same as
    before this existed) -- actor_kafedra_id is ignored in that case.
    kafedra_mudiri (new) passes restricted=True and its own kafedra_id, which
    restricts this to an "ustoz" in that SAME kafedra -- a target outside it
    gets the same 404 as a genuinely missing id, never a 403 that would
    reveal the account exists elsewhere. Critically, restricted=True with
    actor_kafedra_id=None (an unassigned kafedra_mudiri, a state
    corpus.manager_scope() already has to handle) matches NOTHING -- it must
    never be read as "no restriction" the way an admin's actor_kafedra_id=None
    is; an unassigned manager has no "own kafedra" to scope to, so it gets the
    same safe-deny 404 as any other out-of-scope target, not free rein.
    """
    try:
        user_id = str(uuid.UUID(str(user_id)))
    except (ValueError, TypeError, AttributeError):
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404) from None
    direct = bool(enabled) and bool(direct)
    with database(config) as conn:
        row = conn.execute(
            "UPDATE antiplagiat.users SET can_submit_to_corpus=%s,auto_approve_submissions=%s"
            " WHERE id=%s AND role=%s AND (NOT %s OR (%s::uuid IS NOT NULL AND kafedra_id=%s))"
            " RETURNING id,username,can_submit_to_corpus,auto_approve_submissions",
            (bool(enabled), direct, user_id, TEACHER_SUBMISSION_ROLE,
             bool(restricted), actor_kafedra_id, actor_kafedra_id)).fetchone()
        if not row:
            raise ServiceError("not_found", "Foydalanuvchi topilmadi yoki ustoz emas.", 404)
        _record_audit(conn, actor_id, "set_corpus_submission_access", target_id=user_id,
                      detail={"enabled": bool(enabled), "direct": direct})
    return {"id": str(row["id"]), "username": row["username"],
           "can_submit_to_corpus": row["can_submit_to_corpus"],
           "auto_approve_submissions": row["auto_approve_submissions"]}


def set_role(user_id, role, actor_id, actor_role, config=None):
    """Admin panel (roles-phase1 3-bosqich, docs/decisions.md Sect.20) role
    reassignment by id. super_admin is refused here on purpose -- the runtime
    DB grant alone does not stop it, so this is the one place that does;
    manage.py assign_role (CLI, privileged DB password) stays the only way.

    super_admin oversight pass: the target itself must not already be a
    super_admin (same _block_super_admin_target() every other admin-panel
    mutation uses -- this was previously missing here, the one real gap this
    pass closes). Promoting an account TO "admin", or changing the role of an
    account that is ALREADY "admin", is further restricted to a super_admin
    caller -- an ordinary admin manages talaba/ustoz/kafedra_mudiri only, so
    it can never mint or demote a sibling admin.
    """
    if role not in ROLES or role == "super_admin":
        raise ServiceError("validation_error", "Noma'lum yoki ruxsat etilmagan rol.", 400)
    try:
        user_id = str(uuid.UUID(str(user_id)))
    except (ValueError, TypeError, AttributeError):
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404) from None
    with database(config) as conn:
        _block_super_admin_target(conn, user_id)
        current = conn.execute("SELECT role FROM antiplagiat.users WHERE id=%s", (user_id,)).fetchone()
        if (role == "admin" or (current and current["role"] == "admin")) and actor_role != "super_admin":
            raise ServiceError("forbidden", "Admin rolini faqat super_admin belgilay yoki o'zgartira oladi.", 403)
        row = conn.execute("UPDATE antiplagiat.users SET role=%s WHERE id=%s RETURNING id,username,role",
                           (role, user_id)).fetchone()
        if not row:
            raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404)
        _record_audit(conn, actor_id, "set_role", target_id=user_id,
                      detail={"from": current["role"] if current else None, "to": role})
    return {"id": str(row["id"]), "username": row["username"], "role": row["role"]}


def _block_super_admin_target(conn, user_id):
    """Shared guard for admin-panel actions on ANOTHER account (set_enabled(),
    admin_reset_password()) -- a super_admin's own state/credentials are only
    ever changed via manage.py's CLI (privileged DB password), the same
    restriction set_role() already applies to the role value itself. 404
    either way (missing vs. out-of-reach) so an ordinary admin can't tell
    the two apart. See devlog/2026-12-22.md: an "admin" could reset a
    super_admin's password and sign in as them, or disable their account.
    """
    row = conn.execute("SELECT role FROM antiplagiat.users WHERE id=%s", (user_id,)).fetchone()
    if not row or row["role"] == "super_admin":
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404)


def _record_audit(conn, actor_id, action, target_id=None, detail=None):
    """General admin-action audit trail (super_admin oversight pass) -- every
    mutating admin-panel call writes one row here, inside its own existing
    transaction/connection. Never logs a password or other secret in detail;
    callers pass only identifiers and before/after role-type values.
    """
    conn.execute(
        "INSERT INTO antiplagiat.admin_audit(id,actor_id,target_id,action,detail) VALUES (%s,%s,%s,%s,%s)",
        (uuid.uuid4(), actor_id, target_id, action, Jsonb(detail) if detail is not None else None))


def record_audit(actor_id, action, target_id=None, detail=None, config=None):
    """Same as _record_audit(), for a caller (e.g. admin_api.create_account)
    with no open connection/transaction of its own to piggyback on."""
    with database(config) as conn:
        _record_audit(conn, actor_id, action, target_id=target_id, detail=detail)


def set_kafedra(user_id, qisqa_kodi, actor_id, config=None):
    """Admin panel (roles-phase1 3-bosqich) kafedra assignment by id. An
    empty/missing qisqa_kodi clears the assignment (kafedra_id=NULL, "umumiy"
    scope) -- the existing CLI departments.assign_user() has no such path, it
    only ever assigns to a real kafedra, so this is a separate implementation
    rather than a shared one. Existence is checked explicitly rather than
    relying on the FK violation, so a bad code is a clean 404, not a
    persistence.database()-sanitized 503.

    super_admin oversight pass: blocks a super_admin target, same reasoning
    as set_role() above (this was the other place that check was missing).
    """
    try:
        user_id = str(uuid.UUID(str(user_id)))
    except (ValueError, TypeError, AttributeError):
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404) from None
    with database(config) as conn:
        _block_super_admin_target(conn, user_id)
        kafedra_id = None
        if qisqa_kodi:
            kafedra = conn.execute("SELECT id FROM antiplagiat.kafedra WHERE qisqa_kodi=%s",
                                   (qisqa_kodi.strip(),)).fetchone()
            if not kafedra:
                raise ServiceError("not_found", "Bunday qisqa koddagi kafedra topilmadi.", 404)
            kafedra_id = kafedra["id"]
        row = conn.execute("UPDATE antiplagiat.users SET kafedra_id=%s WHERE id=%s RETURNING id,username,kafedra_id",
                           (kafedra_id, user_id)).fetchone()
        if not row:
            raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404)
        _record_audit(conn, actor_id, "set_kafedra", target_id=user_id, detail={"qisqa_kodi": qisqa_kodi or None})
    return {"id": str(row["id"]), "username": row["username"],
           "kafedra_id": str(row["kafedra_id"]) if row["kafedra_id"] else None}


def set_enabled(user_id, enabled, actor_id, config=None):
    """Admin panel (roles-phase1 Sect.23) account enable/disable -- previously
    the `users.enabled` column existed and was already enforced at login
    (login()) and session validation (validate_session(), both WHERE u.enabled)
    but nothing anywhere could ever set it to false; this is that missing
    write path. Disabling takes effect immediately on the next request from
    that account (no separate session purge needed -- validate_session()
    already re-checks u.enabled every time).

    Self-disable is refused: an admin locking out their own only working
    account, with no one else around to re-enable it, is a foot-gun this
    function closes rather than one the UI merely discourages.
    """
    try:
        user_id = str(uuid.UUID(str(user_id)))
    except (ValueError, TypeError, AttributeError):
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404) from None
    if not enabled and user_id == str(actor_id):
        raise ServiceError("validation_error", "O‘z akkauntingizni o‘chira olmaysiz.", 400)
    with database(config) as conn:
        # super_admin ham shu yo'l bilan tegilmaydi -- set_role()ning o'zi
        # kabi, bu CLI (manage.py, privilegiyali DB parol) ga qoladi (2026-12-22
        # devlog: "admin" oddiy admin panel orqali "super_admin"ni o'chirib
        # qo'yishi mumkin edi).
        _block_super_admin_target(conn, user_id)
        row = conn.execute("UPDATE antiplagiat.users SET enabled=%s WHERE id=%s RETURNING id,username,enabled",
                           (bool(enabled), user_id)).fetchone()
        if row:
            _record_audit(conn, actor_id, "set_enabled", target_id=user_id, detail={"enabled": bool(enabled)})
    if not row:
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404)
    return {"id": str(row["id"]), "username": row["username"], "enabled": row["enabled"]}


def change_password(user_id, old_password, new_password, config=None):
    """Self-service password change -- roles-phase1 Sect.24. Every role calls
    this on their OWN account only (user_id always comes from require_user(),
    never a path/body parameter -- see accounts_api.py); there is no "change
    someone else's password" path here, that stays manage.py create-user's
    sibling CLI command plus a brand-new account, out of scope for this.

    The current password is required, same reasoning as any ordinary
    change-password flow: a hijacked-but-still-logged-in session should not
    be able to silently lock the real owner out by swapping the password
    unchallenged.

    Every session for this account (including the one making this very
    request) is deleted once the password changes -- a stale session token
    captured earlier must not keep working after the owner believes they have
    rotated it away. The frontend is expected to treat the 401 on its next
    request the same as any other expired session (see useSessionExpired()).
    """
    from backend.manage import MAX_PASSWORD_CHARS, MIN_PASSWORD_CHARS, weak_password_reason
    try:
        user_id = str(uuid.UUID(str(user_id)))
    except (ValueError, TypeError, AttributeError):
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404) from None
    with database(config) as conn:
        row = conn.execute("SELECT username,password_hash FROM antiplagiat.users WHERE id=%s", (user_id,)).fetchone()
    if not row:
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404)
    try:
        HASHER.verify(row["password_hash"], old_password)
    except (VerificationError, InvalidHashError):
        raise ServiceError("credentials", "Joriy parol noto‘g‘ri.", 401) from None
    if not isinstance(new_password, str) or not MIN_PASSWORD_CHARS <= len(new_password) <= MAX_PASSWORD_CHARS:
        raise ServiceError("validation_error", f"Yangi parol {MIN_PASSWORD_CHARS}-{MAX_PASSWORD_CHARS} belgi bo‘lishi kerak.", 400)
    weak = weak_password_reason(new_password, row["username"])
    if weak:
        raise ServiceError("validation_error", f"Juda sodda parol: {weak}.", 400)
    hashed = password_hash(new_password)
    with database(config) as conn:
        conn.execute("UPDATE antiplagiat.users SET password_hash=%s WHERE id=%s", (hashed, user_id))
        conn.execute("DELETE FROM antiplagiat.sessions WHERE user_id=%s", (user_id,))
    return {"status": "changed"}


def admin_reset_password(user_id, new_password, actor_id, config=None):
    """Admin-only password reset for ANOTHER account (roles-phase1 2-bosqich
    kengaytmasi, admin panel) -- change_password()dan farqli, joriy parolni
    so'ramaydi, chunki bu yerda so'rovchi akkauntning o'zi emas, admin/
    super_admin boshqa birov uchun bajaradi. Buni ilgari hech qanday yo'l
    (API ham, CLI ham) qoplamagan edi -- parolini unutgan foydalanuvchi
    uchun o'z-o'zidan amalga oshiriladigan change_password() yetarli emas
    (eski parol kerak), demak yagona chora bo'lib qolardi.

    change_password() bilan bir xil uzunlik/soddalik tekshiruvi va, xuddi
    o'sha sababga ko'ra, akkauntning har bir sessiyasini to'liq tozalash --
    parolni bilmay eski sessiya orqali davom etayotgan kimsa bo'lsa, admin
    parolni almashtirgandan keyin ham davom etolmasligi kerak.
    """
    from backend.manage import MAX_PASSWORD_CHARS, MIN_PASSWORD_CHARS, weak_password_reason
    try:
        user_id = str(uuid.UUID(str(user_id)))
    except (ValueError, TypeError, AttributeError):
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404) from None
    with database(config) as conn:
        row = conn.execute("SELECT username,role FROM antiplagiat.users WHERE id=%s", (user_id,)).fetchone()
    # super_admin'ning paroli shu yo'l bilan almashtirilmaydi -- 2026-12-22
    # devlog'da topilgan teshik aynan shu edi: oddiy "admin" o'zi tanlagan
    # parolni "super_admin"ga o'rnatib, o'sha akkaunt bilan kira olardi. CLI
    # (manage.py, privilegiyali DB parol) yagona yo'l bo'lib qoladi -- set_role()
    # allaqachon xuddi shu rolni shu sabab bilan to'sadi.
    if not row or row["role"] == "super_admin":
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404)
    if not isinstance(new_password, str) or not MIN_PASSWORD_CHARS <= len(new_password) <= MAX_PASSWORD_CHARS:
        raise ServiceError("validation_error", f"Yangi parol {MIN_PASSWORD_CHARS}-{MAX_PASSWORD_CHARS} belgi bo‘lishi kerak.", 400)
    weak = weak_password_reason(new_password, row["username"])
    if weak:
        raise ServiceError("validation_error", f"Juda sodda parol: {weak}.", 400)
    hashed = password_hash(new_password)
    with database(config) as conn:
        conn.execute("UPDATE antiplagiat.users SET password_hash=%s WHERE id=%s", (hashed, user_id))
        conn.execute("DELETE FROM antiplagiat.sessions WHERE user_id=%s", (user_id,))
        # Never the password itself -- detail records only that a reset happened.
        _record_audit(conn, actor_id, "admin_reset_password", target_id=user_id)
    return {"id": user_id, "username": row["username"], "status": "reset"}


def logout(request):
    require_user(request)
    with database() as conn:
        conn.execute("DELETE FROM antiplagiat.sessions WHERE token_hash=%s", (token_hash(request.cookies[COOKIE]),))


def get_profile(user_id, config=None):
    """Full self-profile for GET /auth/me (roles-phase1 Sect.25) -- heavier
    than require_user()'s per-request check (one extra kafedra join), so it
    is deliberately NOT used for require_user's own hot-path query, only for
    the one-off "who am I, in full" read the profile page needs.
    """
    try:
        user_id = str(uuid.UUID(str(user_id)))
    except (ValueError, TypeError, AttributeError):
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404) from None
    with database(config) as conn:
        row = conn.execute(
            "SELECT u.id, u.username, u.role, u.can_submit_to_corpus, u.kafedra_id, u.full_name,"
            " u.created_at, (u.avatar IS NOT NULL) AS has_avatar, u.theme, u.locale,"
            " k.nomi AS kafedra_nomi, k.nomi_ru AS kafedra_nomi_ru, k.nomi_en AS kafedra_nomi_en,"
            " k.nomi_ar AS kafedra_nomi_ar"
            " FROM antiplagiat.users u LEFT JOIN antiplagiat.kafedra k ON k.id = u.kafedra_id"
            " WHERE u.id=%s", (user_id,)).fetchone()
    if not row:
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404)
    return {"id": str(row["id"]), "username": row["username"], "role": row["role"],
           "can_submit_to_corpus": row["can_submit_to_corpus"],
           "kafedra_id": str(row["kafedra_id"]) if row["kafedra_id"] else None,
           "kafedra_nomi": ({"uz": row["kafedra_nomi"], "ru": row["kafedra_nomi_ru"],
                             "en": row["kafedra_nomi_en"], "ar": row["kafedra_nomi_ar"]}
                            if row["kafedra_nomi"] else None),
           "full_name": row["full_name"],
           "created_at": row["created_at"].isoformat(), "has_avatar": row["has_avatar"],
           "theme": row["theme"], "locale": row["locale"]}


def set_full_name(user_id, full_name, config=None):
    """Self-service full-name edit (roles-phase1 Sect.25). An empty/blank
    value CLEARS the name (full_name=NULL) rather than being refused -- a
    user who set a name and changed their mind should be able to go back to
    plain username display without typing a placeholder.
    """
    try:
        user_id = str(uuid.UUID(str(user_id)))
    except (ValueError, TypeError, AttributeError):
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404) from None
    if not isinstance(full_name, str):
        raise ServiceError("validation_error", "full_name satr bo‘lishi kerak.", 400)
    cleaned = full_name.strip()
    if cleaned and any(unicodedata.category(c).startswith("C") for c in cleaned):
        raise ServiceError("validation_error", "To‘liq ism boshqaruv belgilarini o‘z ichiga ololmaydi.", 400)
    if cleaned and not 1 <= len(cleaned) <= 120:
        raise ServiceError("validation_error", "To‘liq ism 1-120 belgi bo‘lishi kerak.", 400)
    with database(config) as conn:
        row = conn.execute("UPDATE antiplagiat.users SET full_name=%s WHERE id=%s RETURNING id,full_name",
                           (cleaned or None, user_id)).fetchone()
    if not row:
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404)
    return {"id": str(row["id"]), "full_name": row["full_name"]}


def set_username(user_id, new_username, config=None):
    """Self-service login (username) change (roles-phase1 Sect.25). Same
    valid_username() shape as account creation and the DB CHECK constraint.
    A taken login is a clean 409, caught inside the transaction exactly like
    manage.py's create_user() catches the same UniqueViolation -- it must be
    turned into a non-psycopg.Error here, or persistence.database() would
    otherwise flatten it into an opaque "database unavailable" 503.
    """
    try:
        user_id = str(uuid.UUID(str(user_id)))
    except (ValueError, TypeError, AttributeError):
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404) from None
    if not valid_username(new_username):
        raise ServiceError("validation_error", "Login: 3-64 kichik lotin harfi/son/_.- bo‘lishi kerak.", 400)
    with database(config) as conn:
        try:
            row = conn.execute("UPDATE antiplagiat.users SET username=%s WHERE id=%s RETURNING id,username",
                               (new_username, user_id)).fetchone()
        except UniqueViolation:
            raise ServiceError("validation_error", "Bu login allaqachon band.", 409) from None
    if not row:
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404)
    return {"id": str(row["id"]), "username": row["username"]}


THEME_CHOICES = ("light", "dark", "system")
LOCALE_CHOICES = ("uz", "en", "ru", "ar")


def set_theme(user_id, theme, config=None):
    """Self-service appearance preference. NULL clears it back to the
    frontend default, same no-placeholder-needed shape as set_full_name()."""
    try:
        user_id = str(uuid.UUID(str(user_id)))
    except (ValueError, TypeError, AttributeError):
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404) from None
    if theme is not None and theme not in THEME_CHOICES:
        raise ServiceError("validation_error", "Tema: light, dark yoki system.", 400)
    with database(config) as conn:
        row = conn.execute("UPDATE antiplagiat.users SET theme=%s WHERE id=%s RETURNING id,theme",
                           (theme, user_id)).fetchone()
    if not row:
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404)
    return {"id": str(row["id"]), "theme": row["theme"]}


def set_locale(user_id, locale, config=None):
    """Self-service language preference."""
    try:
        user_id = str(uuid.UUID(str(user_id)))
    except (ValueError, TypeError, AttributeError):
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404) from None
    if locale is not None and locale not in LOCALE_CHOICES:
        raise ServiceError("validation_error", "Til: uz, en, ru yoki ar.", 400)
    with database(config) as conn:
        row = conn.execute("UPDATE antiplagiat.users SET locale=%s WHERE id=%s RETURNING id,locale",
                           (locale, user_id)).fetchone()
    if not row:
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404)
    return {"id": str(row["id"]), "locale": row["locale"]}


def _sniff_image_mime(raw):
    """No Pillow (docs/decisions.md Sect.25): a cheap magic-byte check rather
    than a real decode. This only rejects obviously-wrong content; it is not
    a substitute for the browser-side X-Content-Type-Options: nosniff header
    that get_avatar's caller sets when serving the bytes back.
    """
    if raw[:8] == b"\x89PNG\r\n\x1a\n":
        return "image/png"
    if raw[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if raw[:4] == b"RIFF" and raw[8:12] == b"WEBP":
        return "image/webp"
    return None


def set_avatar(user_id, raw, config=None):
    try:
        user_id = str(uuid.UUID(str(user_id)))
    except (ValueError, TypeError, AttributeError):
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404) from None
    if not raw or len(raw) > MAX_AVATAR_BYTES:
        raise ServiceError("file_limit", "Rasm 1 MiB dan oshmasligi kerak.", 413)
    mime = _sniff_image_mime(bytes(raw))
    if not mime:
        raise ServiceError("unsupported", "Faqat PNG, JPEG yoki WEBP rasm qabul qilinadi.", 415)
    with database(config) as conn:
        row = conn.execute("UPDATE antiplagiat.users SET avatar=%s, avatar_mime=%s WHERE id=%s RETURNING id",
                           (raw, mime, user_id)).fetchone()
    if not row:
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404)
    return {"status": "updated", "has_avatar": True}


def clear_avatar(user_id, config=None):
    try:
        user_id = str(uuid.UUID(str(user_id)))
    except (ValueError, TypeError, AttributeError):
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404) from None
    with database(config) as conn:
        row = conn.execute("UPDATE antiplagiat.users SET avatar=NULL, avatar_mime=NULL WHERE id=%s RETURNING id",
                           (user_id,)).fetchone()
    if not row:
        raise ServiceError("not_found", "Foydalanuvchi topilmadi.", 404)
    return {"status": "cleared", "has_avatar": False}


def get_avatar(user_id, config=None):
    """Returns (raw_bytes, mime). Deliberately the SAME 404 whether the
    account does not exist or simply has no avatar set -- the existing
    no-existence-leak pattern (see set_kafedra's docstring) applied here so a
    random uuid cannot be used to probe which accounts exist.
    """
    try:
        user_id = str(uuid.UUID(str(user_id)))
    except (ValueError, TypeError, AttributeError):
        raise ServiceError("not_found", "Rasm topilmadi.", 404) from None
    with database(config) as conn:
        row = conn.execute("SELECT avatar, avatar_mime FROM antiplagiat.users WHERE id=%s", (user_id,)).fetchone()
    if not row or row["avatar"] is None:
        raise ServiceError("not_found", "Rasm topilmadi.", 404)
    return bytes(row["avatar"]), row["avatar_mime"]


def list_sessions(user_id, current_token, config=None):
    """Self-service "where am I logged in" (roles-phase1 Sect.25). token_hash
    is never returned to the client -- only a per-row is_current flag,
    computed by comparing hashes server-side the same way logout() finds its
    own session.
    """
    current_hash = token_hash(current_token) if current_token else None
    with database(config) as conn:
        rows = conn.execute(
            "SELECT token_hash, created_at, expires_at FROM antiplagiat.sessions"
            " WHERE user_id=%s AND expires_at>now() ORDER BY created_at DESC", (user_id,)).fetchall()
    return {"items": [{"created_at": row["created_at"].isoformat(), "expires_at": row["expires_at"].isoformat(),
                       "is_current": row["token_hash"] == current_hash} for row in rows]}


def revoke_other_sessions(user_id, current_token, config=None):
    """Sign out of every OTHER session (roles-phase1 Sect.25) -- the current
    one (the request making this very call) is deliberately kept alive,
    unlike change_password()'s full purge, since nothing about the account's
    credentials changed here.
    """
    with database(config) as conn:
        conn.execute("DELETE FROM antiplagiat.sessions WHERE user_id=%s AND token_hash<>%s",
                     (user_id, token_hash(current_token)))
    return {"status": "revoked"}


def platform_metrics(config=None):
    """super_admin oversight pass: platform-wide counters for the admin
    panel's new "Platforma statistikasi" section. Nothing here exists
    anywhere else today -- there was no metrics endpoint at all before this.
    """
    with database(config) as conn:
        by_role = conn.execute(
            "SELECT role, count(*) AS n, count(*) FILTER (WHERE enabled) AS enabled_n"
            " FROM antiplagiat.users GROUP BY role").fetchall()
        reports_total = conn.execute(
            "SELECT count(*) AS n FROM antiplagiat.reports WHERE deleted_at IS NULL").fetchone()["n"]
        corpus_by_status = conn.execute(
            "SELECT status, count(*) AS n FROM antiplagiat.corpus_documents GROUP BY status").fetchall()
        active_sessions = conn.execute(
            "SELECT count(*) AS n FROM antiplagiat.sessions WHERE expires_at>now()").fetchone()["n"]
    return {
        "users_by_role": {row["role"]: {"total": row["n"], "enabled": row["enabled_n"]} for row in by_role},
        "reports_total": reports_total,
        "corpus_documents_by_status": {row["status"]: row["n"] for row in corpus_by_status},
        "active_sessions": active_sessions,
    }


def list_all_sessions(page=1, config=None, limit=20):
    """super_admin oversight pass: every active session platform-wide, with
    the IP/user-agent login() now records -- same limit+1/offset/has_next
    pagination convention as manage.search_users.
    """
    try:
        page = min(max(int(page), 1), 100_000)
    except (TypeError, ValueError):
        page = 1
    offset = (page - 1) * limit
    with database(config) as conn:
        rows = conn.execute(
            "SELECT u.username, s.created_at, s.expires_at, s.ip_address, s.user_agent"
            " FROM antiplagiat.sessions s JOIN antiplagiat.users u ON u.id=s.user_id"
            " WHERE s.expires_at>now() ORDER BY s.created_at DESC LIMIT %s OFFSET %s",
            (limit + 1, offset)).fetchall()
    return {"has_next": len(rows) > limit,
           "items": [{"username": row["username"], "created_at": row["created_at"].isoformat(),
                      "expires_at": row["expires_at"].isoformat(), "ip_address": row["ip_address"],
                      "user_agent": row["user_agent"]} for row in rows[:limit]]}


def list_audit(page=1, config=None, limit=20):
    """super_admin oversight pass: the general admin-action audit trail
    (role/kafedra/enabled/password-reset/account-creation), newest first --
    same pagination convention as manage.search_users/list_all_sessions.
    """
    try:
        page = min(max(int(page), 1), 100_000)
    except (TypeError, ValueError):
        page = 1
    offset = (page - 1) * limit
    with database(config) as conn:
        rows = conn.execute(
            "SELECT a.created_at, a.action, a.detail, actor.username AS actor_username,"
            " target.username AS target_username"
            " FROM antiplagiat.admin_audit a JOIN antiplagiat.users actor ON actor.id=a.actor_id"
            " LEFT JOIN antiplagiat.users target ON target.id=a.target_id"
            " ORDER BY a.created_at DESC, a.id DESC LIMIT %s OFFSET %s",
            (limit + 1, offset)).fetchall()
    return {"has_next": len(rows) > limit,
           "items": [{"created_at": row["created_at"].isoformat(), "action": row["action"],
                      "detail": row["detail"], "actor_username": row["actor_username"],
                      "target_username": row["target_username"]} for row in rows[:limit]]}
