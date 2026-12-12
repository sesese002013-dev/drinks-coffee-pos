import { useState, type FormEvent } from "react";
import DeveloperCredit from "../../components/DeveloperCredit";
import { LogoMark } from "../../components/LogoMark";
import type { StoreSettings } from "../settings/storeSettings";
import { authenticate, saveSession } from "./userRepo";
import type { SessionUser } from "./types";

export default function LoginPage({
  settings,
  onLoggedIn
}: {
  settings: StoreSettings;
  onLoggedIn: (user: SessionUser) => void;
}) {
  const [username, setUsername] = useState("");
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setBusy(true);
    try {
      const user = await authenticate(username, pin);
      saveSession(user);
      onLoggedIn(user);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "تعذر تسجيل الدخول");
      setPin("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login-screen">
      <div className="login-card">
        <div className="login-brand">
          <LogoMark settings={settings} />
        </div>

        <div className="login-heading">
          <h1>تسجيل الدخول</h1>
          <p>اختر حسابك وأدخل الرمز للمتابعة.</p>
        </div>

        <form className="login-form" onSubmit={handleSubmit}>
          <label className="login-field">
            اسم المستخدم
            <input
              value={username}
              onChange={(event) => setUsername(event.target.value)}
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="اسم المستخدم"
              required
              autoFocus
            />
          </label>
          <label className="login-field">
            كلمة المرور
            <input
              type="password"
              inputMode="numeric"
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, "").slice(0, 8))}
              autoComplete="current-password"
              placeholder="كلمة المرور"
              required
            />
          </label>

          {error && <p className="form-error" role="alert">{error}</p>}

          <button type="submit" className="primary-button login-submit" disabled={busy}>
            {busy ? "جارٍ الدخول..." : "دخول"}
          </button>
        </form>

        <DeveloperCredit compact />
      </div>
    </div>
  );
}
