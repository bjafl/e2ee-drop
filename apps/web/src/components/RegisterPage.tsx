// apps/web/src/components/RegisterPage.tsx
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { useAuth, RegisterError } from "@/hooks/useAuth";
import { MIN_PASSWORD_LENGTH, isPasswordLongEnough } from "@/lib/passwordPolicy";
import { safeReturnTo } from "@/lib/returnTo";
import i18n from "@/i18n";
import authEn from "@/locales/en/auth.json";
import authNb from "@/locales/nb/auth.json";

i18n.addResourceBundle("en", "auth", authEn, true, false);
i18n.addResourceBundle("nb", "auth", authNb, true, false);

export function RegisterPage() {
  const { t } = useTranslation("auth");
  const { register } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  // Same contract as LoginPage: callers (e.g. the send-link claim view) pass
  // `state: { returnTo }` so a new user lands back where they came from.
  const returnTo = safeReturnTo((location.state as { returnTo?: unknown } | null)?.returnTo);
  const [email, setEmail] = useState("");
  const [username, setUsername] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState<string | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState<ReactNode | null>(null);

  // Maps a rejected register() call to a specific, translated message for
  // each status the server can actually return (see apps/api/src/routes/
  // auth.ts's /register handler) rather than the single generic fallback
  // this used to show for every failure. The 409 case is deliberately
  // field-agnostic — it must not say whether the email or the username was
  // the one already in use, since that distinction is exactly the
  // enumeration signal the server's SEC11 trade-off comment says is
  // accepted, not something to sharpen further — but it does link to
  // /login, since a real user re-registering their own email is the whole
  // justification for accepting that trade-off in the first place.
  const errorMessageFor = (err: unknown): ReactNode => {
    if (err instanceof RegisterError) {
      switch (err.status) {
        case 409:
          return (
            <>
              {t("register.errors.inUse")} <Link to="/login" state={returnTo ? { returnTo } : undefined}>{t("register.errors.inUseLink")}</Link>
            </>
          );
        case 400:
          return t("register.errors.invalidUsername");
        case 403:
          return t("register.errors.registrationDisabled");
        case 429:
          return t("register.errors.rateLimited");
      }
    }
    return t("register.errors.failed");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    // Client-side only by necessity — the server never sees the password
    // (see lib/passwordPolicy.ts). Checked before register() so a too-short
    // password never pays the Argon2id derivations.
    if (!isPasswordLongEnough(password)) {
      setError(t("register.errors.passwordTooShort", { min: MIN_PASSWORD_LENGTH }));
      return;
    }
    try {
      const { recoveryCode: code } = await register({ email, username, name, password });
      setRecoveryCode(code);
    } catch (err) {
      setError(errorMessageFor(err));
    }
  };

  if (recoveryCode && !confirmed) {
    return (
      <Card className="mx-auto mt-12 max-w-md">
        <CardHeader>
          <CardTitle>{t("register.recoveryTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <Alert variant="destructive">
            <AlertDescription>{t("register.recoveryWarning")}</AlertDescription>
          </Alert>
          <p className="break-all rounded bg-muted p-2 font-mono text-sm">{recoveryCode}</p>
          <Button
            onClick={() => {
              if (returnTo) {
                navigate(returnTo, { replace: true });
                return;
              }
              setConfirmed(true);
            }}
          >{t("register.recoveryConfirm")}</Button>
        </CardContent>
      </Card>
    );
  }

  // Without a returnTo, once the recovery code is confirmed there's nowhere
  // established to send the user yet: this codebase has no logged-in "my account" landing page (that
  // arrives in Plan 3) and no page here uses useNavigate — CreateLinkPage and
  // UploadPage both end on a bare terminal message after success rather than
  // redirecting. We follow that same pattern deliberately rather than invent a
  // redirect target that doesn't exist yet.
  if (confirmed) return <p>{t("register.title")} ✓</p>;

  return (
    <Card className="mx-auto mt-12 max-w-md">
      <CardHeader>
        <CardTitle>{t("register.title")}</CardTitle>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={handleSubmit}>
          {error && <p role="alert">{error}</p>}
          <div>
            <label htmlFor="email">{t("register.email")}</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded border p-2"
            />
          </div>
          <div>
            <label htmlFor="username">{t("register.username")}</label>
            <input
              id="username"
              autoComplete="username"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full rounded border p-2"
            />
          </div>
          <div>
            <label htmlFor="name">{t("register.name")}</label>
            <input
              id="name"
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded border p-2"
            />
          </div>
          <div>
            <label htmlFor="password">{t("register.password")}</label>
            <input
              id="password"
              type="password"
              autoComplete="new-password"
              aria-describedby="password-hint"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full rounded border p-2"
            />
            <p id="password-hint" className="text-sm text-muted-foreground">
              {t("register.passwordHint", { min: MIN_PASSWORD_LENGTH })}
            </p>
          </div>
          <Button type="submit">{t("register.submit")}</Button>
          <p>
            <Link to="/login" state={returnTo ? { returnTo } : undefined}>
              {t("register.loginLink")}
            </Link>
          </p>
        </form>
      </CardContent>
    </Card>
  );
}
