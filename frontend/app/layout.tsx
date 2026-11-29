import type { Metadata } from "next";
import "./globals.css";
import AccountShell from "./account-shell";
import { ToastProvider } from "./ui/Toast";

export const metadata: Metadata = {
  title: "Islom akademiyasi — Antiplagiat",
  description: "Ilmiy hujjatlardagi matn o‘xshashligini tekshirish platformasi.",
  icons: { icon: "/assets/favicon.svg" },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="uz">
      <body><ToastProvider><AccountShell>{children}</AccountShell></ToastProvider></body>
    </html>
  );
}
