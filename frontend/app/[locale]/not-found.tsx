import { getTranslations } from "next-intl/server";
import { Link } from "../../i18n/navigation";
import { IconSearch } from "../icons";
import { Rise } from "../motion";
import { Card, EmptyState } from "../ui/primitives";
import uiStyles from "../ui/ui.module.css";

export default async function NotFound() {
  const t = await getTranslations("errors");
  return <Rise><Card>
    <EmptyState icon={<IconSearch />} title={t("notFoundTitle")} description={t("notFoundDescription")}
      action={<Link href="/" className={uiStyles.linkBtn}>{t("backHome")}</Link>} />
  </Card></Rise>;
}
