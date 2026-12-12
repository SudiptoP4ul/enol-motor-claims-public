import type { ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { homePathFor } from "../auth/homePath";
import type { UserRole } from "../lib/api";

/**
 * Shows its children only to signed-in users with the given role.
 * Anyone else is sent to the login page or to their own homepage.
 * (This is for a smooth experience only; the backend does the real security checks.)
 */
export function ProtectedRoute({ role, children }: { role: UserRole; children: ReactNode }) {
  const { session, profile, loading } = useAuth();

  if (loading) {
    return (
      <div className="centered">
        <div className="spinner" role="status" aria-label="Loading" />
      </div>
    );
  }
  if (!session || !profile?.role) return <Navigate to="/login" replace />;
  if (profile.role !== role) return <Navigate to={homePathFor(profile.role)} replace />;
  return <>{children}</>;
}
