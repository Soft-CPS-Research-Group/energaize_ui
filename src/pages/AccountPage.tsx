import { useId, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Camera, Database, LayoutGrid, ShieldCheck, UserRound } from "lucide-react";
import { identity } from "../api/identityApi";
import { Button } from "../components/ui/Button";
import { PageHeader } from "../components/ui/PageHeader";
import { ProfileAvatar } from "../components/ui/ProfileAvatar";
import { useAuth } from "../contexts/AuthContext";
import { useUI } from "../contexts/UIContext";
import type { UserRole } from "../types";
import { roleHomePath, roleLabel } from "../utils/roles";
import { AccountLifecycle } from "./AccountLifecycle";
import "./Accounts.css";

const sections = [
  { id: "profile", label: "Profile", icon: UserRound },
  { id: "security", label: "Sign-in & security", icon: ShieldCheck },
  { id: "workspace", label: "Workspace", icon: LayoutGrid },
  { id: "data", label: "Data & access", icon: Database },
] as const;

export function AccountPage(): JSX.Element {
  const { session, updateProfile, refreshProfile, logout, switchRole } = useAuth();
  const { theme, setTheme } = useUI();
  const navigate = useNavigate();
  const panelId = "account-panel-" + useId().replace(/:/g, "");
  const [section, setSection] = useState<(typeof sections)[number]["id"]>("profile");
  const [name, setName] = useState(session?.name || "");
  const [timezone, setTimezone] = useState(session?.timezone || "Europe/Lisbon");
  const [language, setLanguage] = useState(session?.language || "pt");
  const [email, setEmail] = useState(session?.contact_email || "");
  const [emailPassword, setEmailPassword] = useState("");
  const [current, setCurrent] = useState("");
  const [password, setPassword] = useState("");
  const [repeat, setRepeat] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function run(action: () => Promise<void>, success: string) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      await action();
      setMessage(success);
    } catch (problem) {
      setError(problem instanceof Error ? problem.message : "The account update failed.");
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      throw new Error("Choose a JPG, PNG or WebP image.");
    }
    if (file.size > 5_000_000) throw new Error("Choose an image up to 5 MB.");
    const data = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("Could not read the selected photo."));
      reader.readAsDataURL(file);
    });
    await identity("/avatar", "PUT", { data });
    await refreshProfile();
  }

  return (
    <div className="page account-page account-workspace account-settings">
      <PageHeader title="My account" />
      <div className="account-settings-layout">
        <nav className="account-settings-nav" aria-label="Account settings">
          {sections.map(({ id, label, icon: Icon }) => (
            <button type="button" key={id} aria-controls={panelId} aria-current={section === id ? "true" : undefined}
              disabled={busy} onClick={() => { setSection(id); setMessage(""); setError(""); }}>
              <Icon size={16} aria-hidden="true" />
              {label}
            </button>
          ))}
        </nav>

        <div className="account-settings-main" id={panelId}>
          {message && <p role="status" className="account-feedback">{message}</p>}
          {error && <p role="alert" className="error-text">{error}</p>}

          {section === "profile" && (
            <section className="account-settings-panel" aria-labelledby={panelId + "-profile"}>
              <h2 id={panelId + "-profile"}>Profile</h2>
              <div className="account-profile-summary">
                <ProfileAvatar session={session} size="large" />
                <div className="account-profile-identity">
                  <strong>{session?.name}</strong>
                  {session && <p>{roleLabel(session.role)} · {session.email}</p>}
                  <div className="account-profile-photo-actions">
                    <label className="btn btn-secondary account-upload">
                      <Camera size={15} aria-hidden="true" />
                      Change photo
                      <input aria-label="Profile photo" type="file" accept="image/jpeg,image/png,image/webp" disabled={busy}
                        onChange={event => {
                          const file = event.target.files?.[0];
                          if (file) void run(() => upload(file), "Photo saved.");
                          event.target.value = "";
                        }} />
                    </label>
                    {session?.avatar_url && (
                      <Button type="button" variant="ghost" disabled={busy} onClick={() => void run(async () => {
                        await identity("/avatar", "DELETE");
                        await refreshProfile();
                      }, "Photo removed.")}>Remove photo</Button>
                    )}
                  </div>
                  <small>JPG, PNG or WebP · up to 5 MB</small>
                </div>
              </div>

              <form className="account-fields account-profile-form" onSubmit={event => {
                event.preventDefault();
                void run(() => updateProfile({ name, timezone, language }), "Profile saved.");
              }}>
                <label className="account-full-width">Full name
                  <input required maxLength={120} autoComplete="name" value={name} onChange={event => setName(event.target.value)} />
                </label>
                <label>Timezone
                  <input required list={panelId + "-timezones"} value={timezone} onChange={event => setTimezone(event.target.value)} />
                  <datalist id={panelId + "-timezones"}>
                    <option>Europe/Lisbon</option>
                    <option>Atlantic/Azores</option>
                    <option>Europe/Madrid</option>
                    <option>UTC</option>
                  </datalist>
                </label>
                <label>Email language
                  <select value={language} onChange={event => setLanguage(event.target.value)}>
                    <option value="pt">Portuguese</option>
                    <option value="en">English</option>
                  </select>
                </label>
                <div className="account-settings-actions account-full-width">
                  <Button type="submit" variant="primary" disabled={busy}>Save profile</Button>
                </div>
              </form>
            </section>
          )}

          {section === "security" && (
            <section className="account-settings-panel" aria-labelledby={panelId + "-security"}>
              <h2 id={panelId + "-security"}>Sign-in &amp; security</h2>
              <section className="account-settings-group">
                <h3>Contact email</h3>
                <p>Invitations and password recovery arrive here.</p>
                <form className="account-fields" onSubmit={event => {
                  event.preventDefault();
                  void run(async () => {
                    await identity("/contact-email", "POST", { email, password: emailPassword });
                    setEmailPassword("");
                  }, "Confirmation requested. Open the link in your new email to finish.");
                }}>
                  <p className="account-email-status">
                    {session?.email_verified ? "Email confirmed" : session?.contact_email ? "Email confirmation needed" : "Add an email to enable password recovery"}
                  </p>
                  <label>Contact email
                    <input required type="email" autoComplete="email" value={email} onChange={event => setEmail(event.target.value)} />
                  </label>
                  <label>Current password
                    <input required type="password" autoComplete="current-password" value={emailPassword}
                      onChange={event => setEmailPassword(event.target.value)} />
                  </label>
                  <Button type="submit" variant="secondary" disabled={busy}>Send confirmation link</Button>
                </form>
              </section>

              <section className="account-settings-group">
                <h3>Password</h3>
                <p>Changing your password signs out your existing sessions.</p>
                <form className="account-fields" onSubmit={event => {
                  event.preventDefault();
                  void run(async () => {
                    if (password !== repeat) throw new Error("The new passwords do not match.");
                    await identity("/password", "POST", { current_password: current, password });
                    await logout();
                    navigate("/login", { state: { accountMessage: "Password changed. Sign in with your new password." } });
                  }, "Password changed.");
                }}>
                  <label>Current password
                    <input required type="password" autoComplete="current-password" value={current} onChange={event => setCurrent(event.target.value)} />
                  </label>
                  <label>New password
                    <input required minLength={8} maxLength={128} type="password" autoComplete="new-password" value={password}
                      onChange={event => setPassword(event.target.value)} />
                  </label>
                  <label>Repeat new password
                    <input required minLength={8} maxLength={128} type="password" autoComplete="new-password" value={repeat}
                      onChange={event => setRepeat(event.target.value)} />
                  </label>
                  <Button type="submit" variant="secondary" disabled={busy}>Change password</Button>
                </form>
              </section>
            </section>
          )}

          {section === "workspace" && (
            <section className="account-settings-panel" aria-labelledby={panelId + "-workspace"}>
              <h2 id={panelId + "-workspace"}>Workspace</h2>
              <div className="account-fields account-workspace-fields">
                {session && <label>Active role
                  <select value={session.role} disabled={busy} onChange={event => {
                    const role = event.target.value as UserRole;
                    void run(async () => {
                      await switchRole(role);
                      navigate(roleHomePath(role));
                    }, "Workspace changed.");
                  }}>
                    {(session.roles || [session.role]).map(role => <option key={role} value={role}>{roleLabel(role)}</option>)}
                  </select>
                </label>}
                <label>Appearance
                  <select value={theme} onChange={event => setTheme(event.target.value as "light" | "dark")}>
                    <option value="light">Light</option>
                    <option value="dark">Dark</option>
                  </select>
                </label>
                {session?.role === "prosumer" && (
                  <Link className="btn btn-secondary" to="/app/people">Homes and people</Link>
                )}
              </div>
            </section>
          )}

          {section === "data" && (
            <section className="account-settings-panel" aria-labelledby={panelId + "-data"}>
              <h2 id={panelId + "-data"}>Data &amp; access</h2>
              <AccountLifecycle />
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
