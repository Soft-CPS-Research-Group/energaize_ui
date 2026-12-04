import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AuthTransitionScene } from '../components/ui/AuthTransitionScene';

export const AUTH_TRANSITION_DURATION_MS = 3000;
// The arrival keyframes turn on charging at 58%. A ready chooser can open then.
const CHARGING_CONNECTED_MS = Math.round(AUTH_TRANSITION_DURATION_MS * 0.58);
interface TransitionControls {
  pending: boolean;
  begin: (line: string) => void;
  ready: (view?: 'chooser') => void;
  cancel: () => void;
}
const AuthTransitionContext = createContext<TransitionControls | null>(null);

/** Lives above routing so the real destination mounts during the same animation. */
export function AuthTransitionProvider({ children }: { children: ReactNode }): JSX.Element {
  const [pending, setPending] = useState(false);
  const started = useRef<number | null>(null);
  const [line, setLine] = useState('');
  const timer = useRef<number>();
  const begin = useCallback((message: string) => {
    window.clearTimeout(timer.current);
    started.current = performance.now();
    setLine(message);
    setPending(true);
  }, []);
  const ready = useCallback((view?: 'chooser') => {
    if (started.current === null) return;
    const duration = view === 'chooser' ? CHARGING_CONNECTED_MS : AUTH_TRANSITION_DURATION_MS;
    const remaining = duration - (performance.now() - started.current);
    started.current = null;
    if (remaining > 0) timer.current = window.setTimeout(() => setPending(false), remaining);
    else setPending(false);
  }, []);
  const cancel = useCallback(() => {
    window.clearTimeout(timer.current);
    started.current = null;
    setPending(false);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return <AuthTransitionContext.Provider value={{ pending, begin, ready, cancel }}>
    <div className="auth-transition-content" aria-hidden={pending || undefined} {...(pending ? { inert: '' } : {})}>{children}</div>
    {pending && <AuthTransitionScene mode="login" line={line} />}
  </AuthTransitionContext.Provider>;
}
export function useAuthTransition(): TransitionControls {
  const context = useContext(AuthTransitionContext);
  if (!context) throw new Error('useAuthTransition must be used inside AuthTransitionProvider');
  return context;
}
