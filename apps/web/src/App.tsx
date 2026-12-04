import { Routes, Route, Navigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { HomePage } from "@/components/HomePage";
import { CreateLinkPage } from "@/components/CreateLinkPage";
import { UploadPage } from "@/components/UploadPage";
import { ReceivePage } from "@/components/ReceivePage";
import { RegisterPage } from "@/components/RegisterPage";
import { LoginPage } from "@/components/LoginPage";
import { RequestPasswordResetPage } from "@/components/RequestPasswordResetPage";
import { ConfirmPasswordResetPage } from "@/components/ConfirmPasswordResetPage";
import { VerifyEmailPage } from "@/components/VerifyEmailPage";
import { ContactsPage } from "@/components/ContactsPage";
import { NewLinkPage } from "@/components/NewLinkPage";
import { NewLinkChooserPage } from "@/components/NewLinkChooserPage";
import { RequestLinkPage } from "@/components/RequestLinkPage";
import { AccountPage } from "@/components/AccountPage";
import { InboxPage } from "@/components/InboxPage";
import { NavBar } from "@/components/NavBar";
import { AuthProvider } from "@/hooks/useAuth";

function Footer() {
  const { t } = useTranslation("common");
  return (
    <footer className="border-t">
      <div className="mx-auto flex max-w-[1168px] flex-wrap justify-between gap-4 px-4 py-4 text-xs leading-4 text-muted-foreground md:px-6">
        <span>{t("footer.selfHosted")}</span>
        <a href="https://github.com/bjafl/e2ee-drop" rel="noreferrer" target="_blank">
          {t("footer.source")}
        </a>
      </div>
    </footer>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <div className="flex min-h-svh flex-col">
        <NavBar />
        <div className="flex-1">
          <Routes>
            <Route path="/" element={<HomePage />} />
            <Route path="/create" element={<CreateLinkPage />} />
            <Route path="/send/:slug" element={<UploadPage />} />
            <Route path="/receive/:slug" element={<ReceivePage />} />
            <Route path="/contacts" element={<ContactsPage />} />
            <Route path="/links/new" element={<NewLinkChooserPage />} />
            <Route path="/links/new/receive" element={<NewLinkPage />} />
            <Route path="/links/new/send" element={<RequestLinkPage />} />
            <Route path="/links/request" element={<Navigate to="/links/new/send" replace />} />
            <Route path="/account" element={<AccountPage />} />
            <Route path="/inbox" element={<InboxPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/reset-password" element={<RequestPasswordResetPage />} />
            <Route path="/reset-password/confirm" element={<ConfirmPasswordResetPage />} />
            <Route path="/verify-email/confirm" element={<VerifyEmailPage />} />
          </Routes>
        </div>
        <Footer />
      </div>
    </AuthProvider>
  );
}
