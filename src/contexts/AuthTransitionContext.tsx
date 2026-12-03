import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AuthTransitionScene } from '../components/ui/AuthTransitionScene';

const AUTH_TRANSITION_DELAY_MS = 600;
interface TransitionControls {
  pending: boolean;
  begin: (line: string) => void;
  ready: () => void;
  cancel: () => void;
}
const AuthTransitionContext = createContext<TransitionControls | null>(null);

/** Lives above routing so the real destination mounts during the same animation. */
export function AuthTransitionProvider({ children }: { children: ReactNode }): JSX.Element {
  const [pending, setPending] = useState(false);
  const [showScene, setShowScene] = useState(false);
  const [line, setLine] = useState('');
  const timer = useRef<number>();
  const begin = useCallback((message: string) => {
    window.clearTimeout(timer.current);
    setLine(message);
    setShowScene(false);
    setPending(true);
    timer.current = window.setTimeout(() => setShowScene(true), AUTH_TRANSITION_DELAY_MS);
  }, []);
  const ready = useCallback(() => {
    window.clearTimeout(timer.current);
    setPending(false);
    setShowScene(false);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return <AuthTransitionContext.Provider value={{ pending, begin, ready, cancel: ready }}>
    <div className="auth-transition-content" aria-hidden={showScene || undefined} {...(showScene ? { inert: '' } : {})}>{children}</div>
    {showScene && <AuthTransitionScene mode="login" line={line} />}
  </AuthTransitionContext.Provider>;
}
export function useAuthTransition(): TransitionControls {
  const context = useContext(AuthTransitionContext);
  if (!context) throw new Error('useAuthTransition must be used inside AuthTransitionProvider');
  return context;
}
