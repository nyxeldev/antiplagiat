import type { NextRequest } from "next/server";
import { proxy } from "../../../lib/proxy";

// Vercel enforces a hard 4.5 MB request body limit at the platform level
// (FUNCTION_PAYLOAD_TOO_LARGE) before this handler ever runs -- confirmed to
// apply to BOTH "nodejs" and "edge" runtime (tried edge first; same cap,
// per https://vercel.com/docs/functions/limitations). proxy.ts's own
// MAX_UPLOAD streaming check never gets a chance to run. There is no
// per-request opt-out at this file size on Vercel's current plan; a real fix
// needs a different upload path (e.g. direct-to-storage, or exposing the
// backend to the browser directly for this one route) -- see devlog.
export const runtime = "nodejs";
export async function POST(request: NextRequest) { return proxy(request, "/compare"); }
