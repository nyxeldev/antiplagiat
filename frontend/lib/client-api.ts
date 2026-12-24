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

// Same request/response contract as uploadApi, but driven by XMLHttpRequest
// instead of fetch so the caller can show a real byte-level upload percentage
// (fetch has no portable upload-progress event). onProgress gets a 0-99
// number while bytes are still going out, then `null` once the browser has
// finished sending the body and the request is waiting on the server --
// the body being fully sent is not the same as the server being done, so
// callers should treat `null` as "now processing", not "100%".
export function uploadApiWithProgress(
  path: string,
  options: { method?: string; body: FormData; headers?: Record<string, string>; signal?: AbortSignal },
  onProgress: (percent: number | null) => void,
) {
  const base = process.env.NEXT_PUBLIC_ANTIPLAGIAT_API_ORIGIN;
  const url = base ? `${base}${path}` : `/api${path}`;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- JSON.parse's return, same as response.json() in uploadApi above
  return new Promise<any>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(options.method ?? "POST", url);
    xhr.withCredentials = true;
    xhr.setRequestHeader("X-Antiplagiat-Local", "1");
    for (const [key, value] of Object.entries(options.headers ?? {})) xhr.setRequestHeader(key, value);
    xhr.upload.onprogress = event => { if (event.lengthComputable) onProgress(Math.min(99, (event.loaded / event.total) * 100)); };
    xhr.upload.onload = () => onProgress(null);
    xhr.onerror = () => reject(new TypeError("Failed to fetch"));
    xhr.onload = () => {
      let result = {} as { error?: { file?: string; message?: string } };
      try { result = JSON.parse(xhr.responseText); } catch { /* non-JSON error page from an intermediary */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(result);
      else reject(new ApiError(`${result.error?.file ? `${result.error.file}: ` : ""}${result.error?.message ?? "So‘rov bajarilmadi."}`, xhr.status));
    };
    const signal = options.signal;
    if (signal) {
      if (signal.aborted) { reject(signal.reason); return; }
      signal.addEventListener("abort", () => { xhr.abort(); reject(signal.reason); });
    }
    xhr.send(options.body);
  });
}
