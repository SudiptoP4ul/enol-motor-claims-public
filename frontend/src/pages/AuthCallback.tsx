import { useEffect, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { REQUESTED_ROLE_KEY, useAuth } from "../auth/AuthProvider";
import { homePathFor } from "../auth/homePath";
import { ApiError, apiFetch, type Profile, type UserRole } from "../lib/api";

/** Passed to the login page when the account is registered with the other role. */
export interface RoleConflict {
  existing: UserRole;
  requested: UserRole;
  email: string;
}

/**
 * Google sends the user back here. Supabase finishes the sign-in automatically;
 * we then ask the backend to apply the role the user picked on the login page.
 */
export function AuthCallback() {
  const navigate = useNavigate();
  const { session, loading, refreshProfile, signOut } = useAuth();
  const started = useRef(false);

  useEffect(() => {
    if (loading || started.current) return;
    if (!session) {
      navigate("/login", { replace: true, state: { error: "Sign-in did not complete. Please try again." } });
      return;
    }
    started.current = true;

    const requestedRole = sessionStorage.getItem(REQUESTED_ROLE_KEY) as UserRole | null;
    sessionStorage.removeItem(REQUESTED_ROLE_KEY);

    (async () => {
      try {
        // One role per Google account: if this account already has the other role, say so
        // (the login page shows an alert) instead of signing in to the wrong place.
        const existing = await refreshProfile();
        if (requestedRole && existing?.role && existing.role !== requestedRole) {
          const conflict: RoleConflict = { existing: existing.role, requested: requestedRole, email: existing.email };
          navigate("/login", { replace: true, state: { conflict } });
          return;
        }
        if (requestedRole) {
          await apiFetch<Profile>("/api/me/role", { method: "POST", body: { role: requestedRole } });
        }
        const profile = await refreshProfile();
        if (!profile?.role) throw new Error("Please choose Claimant or Liability Handler and try again.");
        // Leave the login page behind the home page, so Back goes there, not to Google.
        navigate("/login", { replace: true });
        navigate(homePathFor(profile.role));
      } catch (error) {
        await signOut();
        const message = error instanceof ApiError || error instanceof Error ? error.message : "Sign-in failed.";
        navigate("/login", { replace: true, state: { error: message } });
      }
    })();
  }, [loading, session, navigate, refreshProfile, signOut]);

  return (
    <div className="centered">
      <div style={{ display: "grid", justifyItems: "center", gap: 14 }}>
        <div className="spinner" role="status" aria-label="Signing you in" />
        <p className="muted">Signing you in…</p>
      </div>
    </div>
  );
}
