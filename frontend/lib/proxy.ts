import type { NextRequest } from "next/server";

const MAX_UPLOAD = 300 * 1024 * 1024 + 64 * 1024;
const MAX_CORPUS_UPLOAD = 100 * 1024 * 1024 + 64 * 1024;
const MAX_AVATAR_UPLOAD = 1024 * 1024 + 64 * 1024;
const AVATAR_GET_PATTERN = /^\/auth\/avatar\/[0-9a-f-]{36}$/i;
function error(message: string, status: number) {
  return Response.json({ error: { message } }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function proxy(request: NextRequest, path: string) {
  const mutation = !["GET", "HEAD"].includes(request.method);
  const origin = process.env.ANTIPLAGIAT_PUBLIC_ORIGIN ?? "http://127.0.0.1:3000";
  if (request.headers.get("x-antiplagiat-local") !== "1" ||
      (mutation && request.headers.get("origin") !== origin) ||
      (request.headers.get("origin") && request.headers.get("origin") !== origin) ||
      request.headers.get("sec-fetch-site") === "cross-site" ||
      request.headers.get("host") !== new URL(origin).host ||
      // The hostname this Next.js server itself sees on the incoming request
      // is normally always loopback. Allowing ANTIPLAGIAT_PUBLIC_ORIGIN's own
      // hostname too is what lets a temporary demo tunnel (e.g. cloudflared,
      // see docs/decisions.md [S28]) work -- remove once the tunnel is torn
      // down, by unsetting ANTIPLAGIAT_PUBLIC_ORIGIN.
      !["localhost", "127.0.0.1", "[::1]", new URL(origin).hostname].includes(request.nextUrl.hostname)) {
    return error("Faqat lokal sahifa orqali foydalaning.", 403);
  }
  // Corpus ingest carries one file, so it needs a file sized budget as well.
  // Teacher submissions go through the same CorpusUpload parser as a direct
  // admin add, so they need the same budget.
  const limit = path === "/compare" ? MAX_UPLOAD
    : (path === "/corpus/documents" || path === "/corpus/submissions") ? MAX_CORPUS_UPLOAD
    : path === "/auth/avatar" ? MAX_AVATAR_UPLOAD : 8192;
  const length = Number(request.headers.get("content-length") ?? "0");
  if (!Number.isFinite(length) || length < 0 || length > limit) return error("So‘rov hajmi chegaradan oshdi.", 413);
  const type = request.headers.get("content-type") ?? "";
  if (path === "/compare" && (!type.startsWith("multipart/form-data;") || !request.body)) return error("Fayllarni tanlang.", 400);
  let total = 0;
  const body = mutation && request.body ? request.body.pipeThrough(new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      total += chunk.byteLength;
      if (total > limit) throw new Error("body_limit");
      controller.enqueue(chunk);
    },
  })) : undefined;
  try {
    const api = new URL(process.env.ANTIPLAGIAT_API_URL ?? "http://127.0.0.1:8000");
    // Public deploy (docs/decisions.md [S29]): the backend lives on a real
    // host (e.g. alwaysdata) reached over HTTPS, not proxied from loopback.
    // Opt-in and symmetric with backend/auth.py's ANTIPLAGIAT_PUBLIC_DEPLOY.
    const publicDeploy = process.env.ANTIPLAGIAT_PUBLIC_DEPLOY === "1";
    if (publicDeploy ? (api.protocol !== "https:" || api.username || api.password)
      : (api.protocol !== "http:" || !["127.0.0.1", "localhost", "[::1]"].includes(api.hostname) || api.username || api.password))
      return error("Backend manzili lokal HTTP manzil bo‘lishi kerak.", 503);
    const headers = new Headers({ "X-Antiplagiat-Local": "1" });
    if (publicDeploy) {
      // backend/auth.py's LoginLimiter keys on this under public_deploy()
      // instead of request.client.host, which is always this frontend's own
      // egress address there -- Vercel's edge sets x-forwarded-for on the
      // inbound request itself (overwriting any client-sent value), so the
      // first entry is the real caller, not something the browser can spoof.
      const forwardedFor = request.headers.get("x-forwarded-for");
      const clientIp = forwardedFor?.split(",")[0]?.trim();
      if (clientIp) headers.set("X-Antiplagiat-Client-Ip", clientIp);
    }
    if (type) headers.set("Content-Type", type);
    if (request.headers.get("origin")) headers.set("Origin", request.headers.get("origin")!);
    // super_admin oversight pass (backend/auth.py's login()): without this,
    // the backend only ever sees this proxy's own fetch client as the caller
    // ("node"/undici), never the browser that actually signed in.
    const userAgent = request.headers.get("user-agent");
    if (userAgent) headers.set("User-Agent", userAgent.slice(0, 300));
    const cookie = request.cookies.get("antiplagiat_session")?.value;
    if (cookie && /^[A-Za-z0-9_-]{43}$/.test(cookie)) headers.set("Cookie", `antiplagiat_session=${cookie}`);
    const key = request.headers.get("idempotency-key");
    if (key) headers.set("Idempotency-Key", key);
    const options: RequestInit & { duplex?: "half" } = {
      method: request.method, body, ...(body ? { duplex: "half" as const } : {}), headers,
      cache: "no-store", redirect: "error", signal: AbortSignal.any([request.signal, AbortSignal.timeout(95_000)]),
    };
    const url = new URL(path, api);
    if (path === "/reports") url.search = request.nextUrl.search;
    if (path === "/admin/users" && request.method === "GET") {
      const q = request.nextUrl.searchParams.get("q");
      const page = request.nextUrl.searchParams.get("page");
      const role = request.nextUrl.searchParams.get("role");
      const kafedraId = request.nextUrl.searchParams.get("kafedra_id");
      const enabled = request.nextUrl.searchParams.get("enabled");
      const parts: string[] = [];
      if (q) parts.push(`q=${encodeURIComponent(q.slice(0, 64))}`);
      if (page && /^[0-9]+$/.test(page)) parts.push(`page=${page}`);
      if (role && ["talaba", "ustoz", "kafedra_mudiri", "admin", "super_admin"].includes(role)) parts.push(`role=${role}`);
      if (kafedraId && /^[0-9a-f-]{36}$/i.test(kafedraId)) parts.push(`kafedra_id=${kafedraId}`);
      if (enabled === "true" || enabled === "false") parts.push(`enabled=${enabled}`);
      if (parts.length) url.search = parts.join("&");
    }
    if (path === "/corpus/documents") {
      const page = request.nextUrl.searchParams.get("page");
      const status = request.nextUrl.searchParams.get("status");
      const reviewStatus = request.nextUrl.searchParams.get("review_status");
      const kafedraId = request.nextUrl.searchParams.get("kafedra_id");
      const fanId = request.nextUrl.searchParams.get("fan_id");
      const q = request.nextUrl.searchParams.get("q");
      const parts: string[] = [];
      if (page && /^[0-9]+$/.test(page)) parts.push(`page=${page}`);
      if (status && ["active", "withdrawn", "all"].includes(status)) parts.push(`status=${status}`);
      if (reviewStatus && ["pending", "approved", "rejected"].includes(reviewStatus)) parts.push(`review_status=${reviewStatus}`);
      if (kafedraId && (kafedraId === "umumiy" || /^[0-9a-f-]{36}$/i.test(kafedraId))) parts.push(`kafedra_id=${kafedraId}`);
      if (fanId && (fanId === "umumiy" || /^[0-9a-f-]{36}$/i.test(fanId))) parts.push(`fan_id=${fanId}`);
      if (q) parts.push(`q=${encodeURIComponent(q.slice(0, 200))}`);
      if (parts.length) url.search = parts.join("&");
    }
    if (path === "/corpus/submissions" && request.method === "GET") {
      const page = request.nextUrl.searchParams.get("page");
      if (page && /^[0-9]+$/.test(page)) url.search = `page=${page}`;
    }
    if (path === "/corpus/teachers" && request.method === "GET") {
      const q = request.nextUrl.searchParams.get("q");
      const page = request.nextUrl.searchParams.get("page");
      const parts: string[] = [];
      if (q) parts.push(`q=${encodeURIComponent(q.slice(0, 64))}`);
      if (page && /^[0-9]+$/.test(page)) parts.push(`page=${page}`);
      if (parts.length) url.search = parts.join("&");
    }
    if ((path === "/admin/sessions" || path === "/admin/audit") && request.method === "GET") {
      const page = request.nextUrl.searchParams.get("page");
      if (page && /^[0-9]+$/.test(page)) url.search = `page=${page}`;
    }
    // The only compare options forwarded; everything else stays server decided.
    if (path === "/compare") {
      const parts: string[] = [];
      if (request.nextUrl.searchParams.get("include_corpus") === "true") {
        parts.push("include_corpus=true");
        const normalization = request.nextUrl.searchParams.get("normalization");
        if (normalization === "v3" || normalization === "v3-matching") parts.push(`normalization=${normalization}`);
      }
      if (request.nextUrl.searchParams.get("ocr_requested") === "true") parts.push("ocr_requested=true");
      if (parts.length) url.search = parts.join("&");
    }
    const response = await fetch(url, options);
    // GET /auth/avatar/{id} is the one route that answers with raw image
    // bytes, not JSON -- forward the backend's own Content-Type for it (only
    // on success; a 404 there is still the usual JSON error body).
    const passthroughImage = request.method === "GET" && response.ok && AVATAR_GET_PATTERN.test(path);
    const outgoing = new Headers({
      "Content-Type": passthroughImage ? (response.headers.get("content-type") ?? "application/octet-stream")
        : "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    });
    for (const value of response.headers.getSetCookie()) outgoing.append("Set-Cookie", value);
    return new Response(response.body, { status: response.status, headers: outgoing });
  } catch {
    if (total > limit) return error("So‘rov hajmi chegaradan oshdi.", 413);
    return error("Backendga ulanib bo‘lmadi yoki vaqt tugadi. Natijani tarixdan tekshiring; qayta urinish bir xil identifikatorni ishlatadi.", 502);
  }
}
