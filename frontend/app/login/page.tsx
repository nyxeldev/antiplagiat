"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";

/** Route shim only — `account-shell.tsx` renders the Login form in place of
 * this page's own output whenever the visitor isn't authenticated, for any
 * path other than "/". This file exists purely so `/login` resolves instead
 * of hitting the global not-found page. Reached only when already logged in
 * (e.g. a stale bookmark), so it just sends them back home. */
export default function LoginPage() {
  const router = useRouter();
  useEffect(() => { router.replace("/"); }, [router]);
  return null;
}
