import type { NextRequest } from "next/server";
import { proxy } from "../../../lib/proxy";

// Vercel's Node.js serverless functions (AWS Lambda-backed) reject any
// request body over 4.5 MB at the platform level (FUNCTION_PAYLOAD_TOO_LARGE)
// before this handler ever runs -- proxy.ts's own MAX_UPLOAD streaming check
// never gets a chance. Edge runtime has no such hard cap; proxy.ts already
// only uses Web-standard fetch/ReadableStream APIs, so it needs no changes.
export const runtime = "edge";
export async function POST(request: NextRequest) { return proxy(request, "/compare"); }
