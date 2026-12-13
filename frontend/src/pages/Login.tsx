import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { homePathFor } from "../auth/homePath";
import { BrandBar } from "../components/Header";
import type { UserRole } from "../lib/api";
import { isSupabaseConfigured } from "../lib/supabase";
import type { RoleConflict } from "./AuthCallback";
import "./Login.css";

const ROLE_BUTTONS: { role: UserRole; label: string }[] = [
  { role: "customer", label: "Claimant" },
  { role: "handler", label: "Liability Handler" },
];

const ROLE_LABEL: Record<UserRole, string> = { customer: "Claimant", handler: "Liability Handler" };

/**
 * One page for both sign-up and log-in: Google creates the account on first use.
 * The app always opens here. If someone is already signed in, we say who they are
 * and let them continue to their homepage or log out.
 */
export function Login() {
  const { session, profile, signInWithGoogle, signOut } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [pendingRole, setPendingRole] = useState<UserRole | null>(null);

  // The sign-in callback page can pass an error, or a role conflict to show as an alert.
  const state = location.state as { error?: string; conflict?: RoleConflict } | null;
  const errorFromCallback = state?.error;
  const [conflict, setConflict] = useState<RoleConflict | null>(state?.conflict ?? null);

  const closeConflict = () => {
    setConflict(null);
    navigate("/login", { replace: true, state: null });
  };
  const switchAccount = async (role: UserRole) => {
    await signOut();
    await handleSignIn(role);
  };

  useEffect(() => {
    if (!conflict) return;
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && closeConflict();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });
  const signedInRole = session && profile?.role ? profile.role : null;

  const handleSignIn = async (role: UserRole) => {
    setPendingRole(role);
    await signInWithGoogle(role);
  };

  return (
    <div className="login-page">
      <BrandBar />

      <main className="login-main">
        <section className="login-card" aria-labelledby="login-heading">
          <p className="login-eyebrow">ENOL - Motor Claims</p>

          {signedInRole ? (
            <>
              <h1 id="login-heading">You're signed in</h1>
              <p className="login-lede">
                {profile?.email} · {ROLE_LABEL[signedInRole]}
              </p>
              <div className="login-roles">
                <button type="button" className="pill-button" onClick={() => navigate(homePathFor(signedInRole))}>
                  Continue
                </button>
                <button type="button" className="pill-button pill-outline" onClick={signOut}>
                  Log out
                </button>
              </div>
            </>
          ) : (
            <>
              <h1 id="login-heading">Log in or register</h1>
              <p className="login-lede">Continue with your Google account.</p>

              {errorFromCallback && <p className="notice">{errorFromCallback}</p>}
              {!isSupabaseConfigured && (
                <p className="notice info">
                  Sign-in is not configured yet. Add the Supabase values to <code>frontend/.env.local</code>.
                </p>
              )}

              <div className="login-roles">
                {ROLE_BUTTONS.map(({ role, label }) => (
                  <button
                    key={role}
                    type="button"
                    className="pill-button"
                    onClick={() => handleSignIn(role)}
                    disabled={!isSupabaseConfigured || pendingRole !== null}
                  >
                    {pendingRole === role ? "Opening Google…" : label}
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      </main>

      {conflict && (
        <div className="sheet-backdrop" onClick={closeConflict}>
          <div className="role-alert glass" role="alertdialog" aria-modal="true" aria-labelledby="role-alert-title"
            aria-describedby="role-alert-text" onClick={(e) => e.stopPropagation()}>
            <span className="role-alert-icon" aria-hidden="true">
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                <path d="M12 8v5M12 16.5v.5" />
                <circle cx="12" cy="12" r="9.5" />
              </svg>
            </span>
            <h2 id="role-alert-title">Already registered as a {ROLE_LABEL[conflict.existing]}</h2>
            <p id="role-alert-text" className="muted">
              {conflict.email} already has a {ROLE_LABEL[conflict.existing]} account, so it can't be used as a{" "}
              {ROLE_LABEL[conflict.requested]}. Each Google account has one role.
            </p>
            <div className="role-alert-actions">
              <button type="button" className="pill-button" onClick={() => navigate(homePathFor(conflict.existing), { replace: true })}>
                Continue as {ROLE_LABEL[conflict.existing]}
              </button>
              <button type="button" className="pill-button pill-outline" onClick={() => switchAccount(conflict.requested)}>
                Use another Google account
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
