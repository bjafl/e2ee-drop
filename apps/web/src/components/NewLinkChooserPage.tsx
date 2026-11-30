import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import i18n from "@/i18n";
import newLinkChooserEn from "@/locales/en/newLinkChooser.json";
import newLinkChooserNb from "@/locales/nb/newLinkChooser.json";

i18n.addResourceBundle("en", "newLinkChooser", newLinkChooserEn, true, false);
i18n.addResourceBundle("nb", "newLinkChooser", newLinkChooserNb, true, false);

export function NewLinkChooserPage() {
  const { t } = useTranslation("newLinkChooser");
  return (
    <div className="mx-auto mt-12 grid max-w-2xl gap-4 px-4 sm:grid-cols-2">
      <Card className="relative">
        <CardHeader>
          <CardTitle>
            <Link to="/links/new/receive" className="after:absolute after:inset-0">
              {t("receiveTitle")}
            </Link>
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">{t("receiveDescription")}</CardContent>
      </Card>
      <Card className="relative">
        <CardHeader>
          <CardTitle>
            <Link to="/links/new/send" className="after:absolute after:inset-0">
              {t("sendTitle")}
            </Link>
          </CardTitle>
        </CardHeader>
        <CardContent className="text-sm text-muted-foreground">{t("sendDescription")}</CardContent>
      </Card>
    </div>
  );
}
