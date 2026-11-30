import { useState } from "react";
import type { ClaimPolicy } from "@e2ee-drop/shared";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import i18n from "@/i18n";
import requestLinkEn from "@/locales/en/requestLink.json";
import requestLinkNb from "@/locales/nb/requestLink.json";

i18n.addResourceBundle("en", "requestLink", requestLinkEn, true, false);
i18n.addResourceBundle("nb", "requestLink", requestLinkNb, true, false);

// I7 (final review): apps/api's env.ts defaults DROP_RETENTION_DAYS_DEFAULT to
// 1, but no frontend-visible response currently exposes the operator's
// configured value before a link exists (see packages/shared/src/api.ts —
// LinkStatusResponse.retentionDays only describes an *existing* link). Per
// the review, hardcoding the documented default as a UI prefill is an
// accepted stand-in until a real "create defaults" response exists; update
// this if the documented backend default ever changes.
const DEFAULT_RETENTION_DAYS_PLACEHOLDER = 1;

// Same stand-in approach as above: the documented DROP_RETENTION_DAYS_MAX
// default (7) is hardcoded here because no response exposes the operator's
// configured value before a link exists. Update if the backend default changes.
const RETENTION_DAYS_MAX_PLACEHOLDER = 7;

const EXPIRY_HOURS_OPTIONS = [24, 168, 720] as const;
const DEFAULT_EXPIRY_HOURS = 168;

type PolicyChoice = "choose" | ClaimPolicy;
const toPolicy = (c: PolicyChoice): ClaimPolicy | null => (c === "choose" ? null : c);

export function RequestLinkPage() {
  const { t } = useTranslation("requestLink");
  const [ownerNote, setOwnerNote] = useState("");
  const [retentionDays, setRetentionDays] = useState<number | "">(DEFAULT_RETENTION_DAYS_PLACEHOLDER);
  const [loginPolicy, setLoginPolicy] = useState<PolicyChoice>("choose");
  const [pinPolicy, setPinPolicy] = useState<PolicyChoice>("choose");
  const [expiresInHours, setExpiresInHours] = useState<number>(DEFAULT_EXPIRY_HOURS);
  const [createdSlug, setCreatedSlug] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const pinDisabled = loginPolicy === "require";
  const retentionMax = Math.min(Math.floor(expiresInHours / 24), RETENTION_DAYS_MAX_PLACEHOLDER);

  const changeLoginPolicy = (choice: PolicyChoice) => {
    setLoginPolicy(choice);
    if (choice === "require") setPinPolicy("choose");
  };

  const clampRetention = (value: number, max: number) => Math.min(Math.max(value, 1), max);

  const changeExpiry = (hours: number) => {
    setExpiresInHours(hours);
    const max = Math.min(Math.floor(hours / 24), RETENTION_DAYS_MAX_PLACEHOLDER);
    if (retentionDays !== "" && retentionDays > max) setRetentionDays(max);
  };

  const submit = async () => {
    setError(null);
    const res = await fetch("/api/links/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ownerNote: ownerNote || undefined,
        retentionDays: retentionDays === "" ? undefined : retentionDays,
        claimLoginPolicy: toPolicy(loginPolicy),
        claimPinPolicy: pinDisabled ? null : toPolicy(pinPolicy),
        expiresInHours,
      }),
    });
    if (!res.ok) {
      setError(t("errors.createFailed"));
      return;
    }
    const body = await res.json();
    setCreatedSlug(body.slug);
  };

  const link = createdSlug ? `${window.location.origin}/receive/${createdSlug}` : null;

  return (
    <Card className="mx-auto mt-12 max-w-md">
      <CardHeader>
        <CardTitle>{t("title")}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {error && <p role="alert">{error}</p>}
        {link && (
          <>
            <p>
              {t("success")} <code className="break-all">{link}</code>
            </p>
            {/* I4 (final review): without this, the initiator has no way back
                to /send/:slug — the page where they'd actually go to send the
                file once the recipient claims this link (design spec §4.1/§4.2).
                Mirrors CreateLinkPage's "go to your download page" pattern, just
                pointing the other direction. */}
            <div className="space-y-2 border-t pt-4">
              <p className="text-sm text-muted-foreground">{t("sendPageHint")}</p>
              <Button asChild variant="secondary">
                <Link to={`/send/${createdSlug}`}>{t("goToSendPage")}</Link>
              </Button>
            </div>
          </>
        )}
        {!link && (
          <>
            <div>
              <label htmlFor="ownerNote">{t("ownerNoteLabel")}</label>
              <textarea
                id="ownerNote"
                value={ownerNote}
                onChange={(e) => setOwnerNote(e.target.value)}
                placeholder={t("ownerNotePlaceholder")}
                className="w-full rounded border p-2 text-sm"
              />
              <p className="text-xs text-muted-foreground">{t("ownerNoteWarning")}</p>
            </div>
            <div>
              <label htmlFor="retentionDays">{t("retentionDaysLabel")}</label>
              <input
                id="retentionDays"
                type="number"
                min={1}
                max={retentionMax}
                value={retentionDays}
                onChange={(e) =>
                  setRetentionDays(e.target.value === "" ? "" : clampRetention(Number(e.target.value), retentionMax))
                }
                className="w-full rounded border p-2 text-sm"
              />
            </div>
            <fieldset className="space-y-1">
              <legend>{t("loginPolicy.legend")}</legend>
              {(["choose", "hide", "require"] as const).map((c) => (
                <label key={c} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="claimLoginPolicy"
                    checked={loginPolicy === c}
                    onChange={() => changeLoginPolicy(c)}
                  />
                  {t(`loginPolicy.${c}`)}
                </label>
              ))}
            </fieldset>
            <fieldset className="space-y-1" disabled={pinDisabled}>
              <legend>{t("pinPolicy.legend")}</legend>
              {(["choose", "hide", "require"] as const).map((c) => (
                <label key={c} className="flex items-center gap-2 text-sm">
                  <input
                    type="radio"
                    name="claimPinPolicy"
                    checked={pinPolicy === c}
                    onChange={() => setPinPolicy(c)}
                  />
                  {t(`pinPolicy.${c}`)}
                </label>
              ))}
              {pinDisabled && <p className="text-xs text-muted-foreground">{t("pinPolicy.disabledHint")}</p>}
            </fieldset>
            <p className="text-xs text-muted-foreground">{t("policyHelper")}</p>
            <div>
              <label htmlFor="expiresInHours">{t("expiry.label")}</label>
              <select
                id="expiresInHours"
                value={expiresInHours}
                onChange={(e) => changeExpiry(Number(e.target.value))}
                className="w-full rounded border p-2 text-sm"
              >
                {EXPIRY_HOURS_OPTIONS.map((h) => (
                  <option key={h} value={h}>
                    {t(`expiry.h${h}`)}
                  </option>
                ))}
              </select>
              <p className="text-xs text-muted-foreground">{t("expiry.hint")}</p>
            </div>
            <Button onClick={submit}>{t("createButton")}</Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}
