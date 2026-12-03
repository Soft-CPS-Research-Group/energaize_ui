import { Navigate, Outlet, useLocation } from "react-router-dom";
import { EntryLoading } from "../components/ui/deferredView";
import { useAuth } from "../contexts/AuthContext";
import type { UserRole } from "../types";
import { roleHomePath } from "../utils/roles";

export function AuthGuard(): JSX.Element {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) return <EntryLoading />;

  if (!isAuthenticated) {
    return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  }

  return <Outlet />;
}

export function RoleGuard({ allowed }: { allowed: UserRole[] }): JSX.Element {
  const { session } = useAuth();

  if (!session) {
    return <Navigate to="/login" replace />;
  }

  if (!allowed.includes(session.role)) {
    return <Navigate to={roleHomePath(session.role)} replace />;
  }

  return <Outlet />;
}

export function RootRedirect(): JSX.Element {
  const { session, isLoading } = useAuth();

  if (isLoading) return <EntryLoading />;
  if (!session) return <Navigate to="/login" replace />;

  return <Navigate to={roleHomePath(session.role)} replace />;
}
