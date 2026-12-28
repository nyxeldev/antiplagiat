import type { NextRequest } from "next/server";
import { proxy } from "../../../lib/proxy";

// See api/compare/route.ts: Vercel's hard 4.5 MB request body cap applies
// here too (corpus document/submission uploads go through this route),
// under "nodejs" or "edge" alike -- not fixable by switching runtime.
export const runtime = "nodejs";
async function handle(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const target = `/${path.join("/")}`;
  const allowed = (request.method === "GET" && (target === "/auth/me" || target === "/auth/sessions" || target === "/reports" ||
      target === "/corpus/documents" || target === "/corpus/submissions" || target === "/corpus/teachers" ||
      target === "/admin/users" || target === "/admin/kafedra" || target === "/admin/fan" || target === "/corpus/fan" ||
      target === "/admin/metrics" || target === "/admin/sessions" || target === "/admin/audit" ||
      /^\/reports\/[0-9a-f-]{36}$/i.test(target) ||
      /^\/corpus\/documents\/[0-9a-f-]{36}$/i.test(target) ||
      /^\/auth\/avatar\/[0-9a-f-]{36}$/i.test(target))) ||
    (request.method === "POST" && (["/auth/login", "/auth/logout", "/auth/change-password", "/auth/full-name",
        "/auth/username", "/auth/theme", "/auth/locale", "/auth/avatar", "/auth/sessions/revoke-others",
        "/corpus/documents", "/corpus/submissions", "/admin/users", "/admin/kafedra", "/admin/fan", "/admin/translate"].includes(target) ||
      /^\/corpus\/documents\/[0-9a-f-]{36}$/i.test(target) ||
      /^\/corpus\/documents\/[0-9a-f-]{36}\/(withdraw|approve|reject)$/i.test(target) ||
      /^\/corpus\/submissions\/[0-9a-f-]{36}\/cancel$/i.test(target) ||
      /^\/users\/[0-9a-f-]{36}\/corpus-submission-access$/i.test(target) ||
      /^\/admin\/users\/[0-9a-f-]{36}\/(role|kafedra|enabled|password)$/i.test(target) ||
      /^\/admin\/kafedra\/[0-9a-f-]{36}$/i.test(target) ||
      /^\/admin\/fan\/[0-9a-f-]{36}$/i.test(target))) ||
    (request.method === "DELETE" && (target === "/auth/avatar" || /^\/reports\/[0-9a-f-]{36}$/i.test(target)));
  if (!allowed) return Response.json({ error: { message: "Topilmadi." } }, { status: 404, headers: { "Cache-Control": "no-store" } });
  return proxy(request, target);
}
export const GET = handle;
export const POST = handle;
export const DELETE = handle;
