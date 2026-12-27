import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const nextConfig: NextConfig = {
  /* config options here */
  images: {
    unoptimized: true,
  },
  async headers() {
    // Conservative, zero-behavior-risk headers only -- no Content-Security-Policy
    // here, since this app inlines a theme-init bootstrap script
    // (app/[locale]/layout.tsx's <Script id="theme-init">) and a CSP tight
    // enough to matter would need a nonce/hash wired through that script and
    // testing across every page before it could ship safely.
    return [{
      source: "/:path*",
      headers: [
        { key: "X-Frame-Options", value: "DENY" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      ],
    }];
  },
  allowedDevOrigins: [
    "127.0.0.1",
    // Temporary public demo tunnel (see docs/decisions.md [S28]) -- this is
    // Next's own dev-only cross-origin asset/hydration guard, a second,
    // separate gate from proxy.ts's local-only check above it. Without the
    // tunnel's host here, the dev server silently serves a client that never
    // hydrates for that origin (stuck on a loading state, no visible error).
    ...(process.env.ANTIPLAGIAT_PUBLIC_ORIGIN ? [new URL(process.env.ANTIPLAGIAT_PUBLIC_ORIGIN).hostname] : []),
  ],
};

export default withNextIntl(nextConfig);
