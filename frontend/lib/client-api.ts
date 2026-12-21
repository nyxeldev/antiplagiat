export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function api(path: string, options: RequestInit = {}) {
  const response = await fetch(`/api${path}`, {
    ...options, cache: "no-store", headers: { "X-Antiplagiat-Local": "1", ...options.headers },
  });
  const result = await response.json();
  if (!response.ok) throw new ApiError(`${result.error?.file ? `${result.error.file}: ` : ""}${result.error?.message ?? "So‘rov bajarilmadi."}`, response.status);
  return result;
}

// Large uploads (/compare, /corpus/documents, /corpus/submissions) can't go
// through frontend/app/api/.../route.ts on a public (Vercel) deploy: Vercel
// enforces a hard 4.5 MB request body limit on its own serverless functions,
// well under this app's upload limits -- see devlog/2026-12-21.md. When
// NEXT_PUBLIC_ANTIPLAGIAT_API_ORIGIN is set (public deploy only; unset in
// local dev, where the existing /api proxy path is unaffected and used
// as-is), these three routes instead call the backend's own origin
// directly, which the backend CORS-allows only for this exact origin with
// credentials (backend/main.py) -- auth.guard()'s Origin/local-marker
// checks (unchanged) still gate every request regardless of this origin
// choice.
export async function uploadApi(path: string, options: RequestInit = {}) {
  const base = process.env.NEXT_PUBLIC_ANTIPLAGIAT_API_ORIGIN;
  const response = await fetch(base ? `${base}${path}` : `/api${path}`, {
    ...options, cache: "no-store", credentials: "include",
    headers: { "X-Antiplagiat-Local": "1", ...options.headers },
  });
  const result = await response.json();
  if (!response.ok) throw new ApiError(`${result.error?.file ? `${result.error.file}: ` : ""}${result.error?.message ?? "So‘rov bajarilmadi."}`, response.status);
  return result;
}
