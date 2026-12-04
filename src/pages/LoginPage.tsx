import { AuthTransitionScene } from "../components/ui/AuthTransitionScene";
import { AUTH_TRANSITION_DURATION_MS, useAuthTransition } from "../contexts/AuthTransitionContext";
import { motion } from "framer-motion";
import { AuthBackdrop } from "../components/ui/AuthBackdrop";
import { Eye, EyeOff, Info, Lock, Mail } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { InstitutionalDock } from "../components/layout/InstitutionalDock";
import { Modal } from "../components/ui/Modal";
import { EVChargingLoader } from "../components/ui/EVChargingLoader";
import { APP_NAME, AUTH_SCENE_STORAGE_KEY, MOCK_USERS } from "../constants";
import { useAuth } from "../contexts/AuthContext";
import { useUI } from "../contexts/UIContext";
import { TestAccountPicker } from "../components/ui/TestAccountPicker";
import type { TestAccountChoice } from "../api/testAccounts";
import { prepareAppRoute } from "../routes/entryViews";
import { prepareCommunityEntry } from "../routes/entryResources";
import { loadCommunityConsole, usesCommunityConsole } from "../routes/communityConsole";
import { roleHomePath } from "../utils/roles";
import { communityDisplayName } from "../utils/communityDisplayName";

import "./MediterraneanLogin.css";

const MEDITERRANEAN_SCENES = [
  "olive-retreat",
  "sunset-villa",
  "coastal-village",
  "coastal-courtyard",
  "limestone-courtyard",
  "vineyard",
].map(name => ({
  day: `/assets/mediterranean/login-${name}.webp`,
  night: `/assets/mediterranean/login-${name}-night.webp`,
}));

const LOGIN_SCENE_LINES = [
  "A brighter day starts here.",
  "Your energy, connected.",
  "Welcome to your energy community."
] as const;

const LOGOUT_SCENE_LINES = [
  "You have signed out.",
  "You have signed out.",
  "You have signed out."
] as const;

type AuthSceneMode = "none" | "logout";
const LOGOUT_SCENE_DURATION_MS = AUTH_TRANSITION_DURATION_MS;

function pickRandomLine(lines: readonly string[]): string {
  return lines[Math.floor(Math.random() * lines.length)] || "";
}

const DEFAULT_LOGIN_EMAIL = "rec@energaize.io";

export function LoginPage(): JSX.Element {
  const { session, login, switchRole } = useAuth();
  const transition = useAuthTransition();
  const { theme, setTheme } = useUI();
  const navigate = useNavigate();
  const [email, setEmail] = useState(DEFAULT_LOGIN_EMAIL);
  const [password, setPassword] = useState(MOCK_USERS[DEFAULT_LOGIN_EMAIL].password);
  const [remember, setRemember] = useState(true);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [authScene, setAuthScene] = useState<AuthSceneMode>("none");
  const [authSceneLine, setAuthSceneLine] = useState("");
  const [accountsModalOpen, setAccountsModalOpen] = useState(false);
  const sceneTimeoutRef = useRef<number | null>(null);
  const [choice,setChoice]=useState<TestAccountChoice|null>(null);
  const chooseAccount=(selected:TestAccountChoice)=>{
    if (selected.context.role === 'rec_manager') void loadCommunityConsole().catch(() => {});
    setChoice(selected);setEmail(selected.account.email);
    setPassword(MOCK_USERS[selected.account.email]?.password||'');
    setRemember(true);setError(null);setAccountsModalOpen(false);
  };

  useEffect(() => {
    const stored = sessionStorage.getItem(AUTH_SCENE_STORAGE_KEY);
    if (stored === "logout") {
      sessionStorage.removeItem(AUTH_SCENE_STORAGE_KEY);
      setAuthScene("logout");
      setAuthSceneLine(pickRandomLine(LOGOUT_SCENE_LINES));
    }
  }, []);

  useEffect(() => {
    if (authScene !== "logout") return;
    if (sceneTimeoutRef.current) {
      window.clearTimeout(sceneTimeoutRef.current);
      sceneTimeoutRef.current = null;
    }
    sceneTimeoutRef.current = window.setTimeout(() => {
      setAuthScene("none");
      setAuthSceneLine("");
      sceneTimeoutRef.current = null;
    }, LOGOUT_SCENE_DURATION_MS);
    return () => {
      if (sceneTimeoutRef.current) {
        window.clearTimeout(sceneTimeoutRef.current);
        sceneTimeoutRef.current = null;
      }
    };
  }, [authScene]);

  useEffect(() => {
    return () => {
      if (sceneTimeoutRef.current) {
        window.clearTimeout(sceneTimeoutRef.current);
        sceneTimeoutRef.current = null;
      }
    };
  }, []);

  if (session && !transition.pending) {
    return <Navigate to={roleHomePath(session.role)} replace />;
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (authScene !== "none" || transition.pending) return;
    setLoading(true);
    setError(null);
    transition.begin(pickRandomLine(LOGIN_SCENE_LINES));
    try {
      let signedIn = await login({ email, password, remember });
      if(choice?.account.email.toLowerCase()===email.trim().toLowerCase()){
        if(choice.context.role!==signedIn.role)signedIn=await switchRole(choice.context.role);
        if(choice.context.community_id)sessionStorage.setItem('console-community',choice.context.community_id);
        if(choice.context.site_id)sessionStorage.setItem('console-site-'+signedIn.id,choice.context.site_id);
      }
      // Mount the real workspace now. Its readiness signal releases the overlay
      // after the minimum animation time, without remounting or fetching twice.
      const destination = roleHomePath(signedIn.role);
      if (usesCommunityConsole(signedIn.role, destination)) {
        prepareCommunityEntry(signedIn, destination);
        void loadCommunityConsole().catch(() => {});
      } else if (destination.startsWith('/app')) {
        void prepareAppRoute(destination).catch(() => {});
      }
      navigate(destination, { replace: true });
      if (signedIn.role !== "prosumer" && signedIn.role !== "rec_manager") transition.ready();
    } catch (err) {
      transition.cancel();
      setLoading(false);
      setError(err instanceof Error ? err.message : "Unexpected authentication error");
    }
  }

  return (
    <div className="login-page mediterranean-login">
      <AuthBackdrop scenes={MEDITERRANEAN_SCENES} night={theme === "dark"} showMotionControl={false} />
      <div className="login-overlay" />
      {authScene === "logout" ? (
        <AuthTransitionScene mode={authScene} line={authSceneLine} />
      ) : null}

      <button
        className="login-accounts-trigger"
        type="button"
        title="Test accounts"
        aria-label="View test accounts"
        onClick={() => setAccountsModalOpen(true)}
      >
        <Info size={16} />
      </button>

      <div className="login-theme-switch" role="group" aria-label="Appearance">
        <button
          type="button"
          className={`theme-mini${theme === "light" ? " is-active" : ""}`}
          aria-pressed={theme === "light"}
          onClick={() => setTheme("light")}
        >
          Light
        </button>
        <button
          type="button"
          className={`theme-mini${theme === "dark" ? " is-active" : ""}`}
          aria-pressed={theme === "dark"}
          onClick={() => setTheme("dark")}
        >
          Dark
        </button>
      </div>

      <Modal title="Available test accounts" open={accountsModalOpen} onClose={() => setAccountsModalOpen(false)} width="md">
        <TestAccountPicker onSelect={chooseAccount}/>
      </Modal>

      <motion.main
        className="login-content"
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.4, ease: "easeOut" }}
      >
        <section className="login-story" aria-label="EnergAIze">
          <div className="logo-row">
            <img className="login-brand login-brand-light" src="/assets/logos/energaize-light.webp" alt={APP_NAME} />
            <img className="login-brand login-brand-dark" src="/assets/logos/energaize-dark.webp" alt={APP_NAME} />
          </div>
          <h1>A brighter way<br />to live with energy.</h1>
        </section>
        <form className="login-card" onSubmit={onSubmit}>
          <header className="login-welcome">
            <h2>Welcome back.</h2>
            <p>Sign in to your workspace.</p>
          </header>

          {choice&&<p className="login-test-context">{[communityDisplayName(choice.context.community_name || ""), choice.context.site_name || choice.account.name].filter(Boolean).join(" · ")}</p>}
          <label>
            <span>Email</span>
            <div className="input-wrap">
              <Mail size={15} />
              <input
                value={email}
                onChange={(event) => {setEmail(event.target.value);setChoice(null);}}
                type="email"
                autoComplete="username"
                placeholder="you@energaize.io"
                required
              />
            </div>
          </label>

          <label>
            <span>Password</span>
            <div className="input-wrap">
              <Lock size={15} />
              <input
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="Password"
                required
              />
              <button
                className="ghost-inline"
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
              >
                {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
              </button>
            </div>
          </label>

          <div className="login-helpers">
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={remember}
                onChange={(event) => setRemember(event.target.checked)}
              />
              <span>Remember me</span>
            </label>
            <Link to="/forgot-password" className="link-btn">Forgot password?</Link>
          </div>

          {error ? <p className="error-text" role="alert">{error}</p> : null}

          <button type="submit" className="btn btn-primary btn-md login-submit" disabled={loading}>
            {loading ? <EVChargingLoader compact /> : "Log in"}
          </button>


        </form>

      </motion.main>

      <InstitutionalDock />
    </div>
  );
}
