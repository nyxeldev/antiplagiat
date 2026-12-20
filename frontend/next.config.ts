import type { NextConfig } from "next";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./i18n/request.ts");

const nextConfig: NextConfig = {
  /* config options here */
  images: {
    unoptimized: true,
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
