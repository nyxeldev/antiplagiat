"use client";
import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { IconAlertCircle } from "../icons";
import { Rise } from "../motion";
import { Button, Card, EmptyState } from "../ui/primitives";

export default function ErrorBoundary({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations("errors");
  useEffect(() => { console.error(error); }, [error]);
  return <Rise><Card>
    <EmptyState icon={<IconAlertCircle />} title={t("crashTitle")} description={t("crashDescription")}
      action={<Button onClick={reset}>{t("retry")}</Button>} />
  </Card></Rise>;
}
