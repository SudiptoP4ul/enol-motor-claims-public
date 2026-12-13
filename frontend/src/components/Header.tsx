import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { useCanGoBack } from "../lib/backStack";
import { useKeepOnScreen } from "../lib/keepOnScreen";
import { Avatar } from "./Avatar";
import { Logo } from "./Logo";
import "./Header.css";

interface Props {
  name: string | null;
  email: string | null | undefined;
  avatarUrl: string | null | undefined;
  details: [string, string][];
  onEditProfile?: () => void;
  children?: ReactNode; // extra items shown before the account button
}

/** The yellow Aviva bar used on every page, so it is the same size everywhere. */
export function BrandBar({ children }: { children?: ReactNode }) {
  const canGoBack = useCanGoBack();
  return (
    <header className="app-header">
      <div className="app-header-inner">
        <div className="app-header-start">
          {/* Same as the browser's Back: closes an open panel first. Hidden when Back would leave the app. */}
          {canGoBack && (
            <button type="button" className="back-button" aria-label="Back" title="Back" onClick={() => window.history.back()}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M15 5l-7 7 7 7" />
              </svg>
            </button>
          )}
          <Link to="/login" className="logo-link" aria-label="Aviva – go to the login page">
            <Logo height={21} tone="navy" />
          </Link>
        </div>
        {children}
      </div>
    </header>
  );
}

/** Aviva-style yellow header with the account menu, shared by the customer and handler pages. */
export function AccountHeader({ name, email, avatarUrl, details, onEditProfile, children }: Props) {
  const { signOut } = useAuth();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useKeepOnScreen(panelRef, open);
  const firstName = name?.split(" ")[0] ?? "Account";

  // Close the menu when clicking anywhere else, or pressing Escape.
  useEffect(() => {
    if (!open) return;
    const onClick = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <BrandBar>
        <div className="app-header-end">
          {children}
          <div className="account" ref={menuRef}>
            <button
              type="button"
              className="account-button"
              aria-label="Your account"
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
            >
              <Avatar name={name} url={avatarUrl} size={28} />
              <span className="account-name">{firstName}</span>
              <svg width="10" height="10" viewBox="0 0 12 12" aria-hidden="true">
                <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>

            {open && (
              <div className="account-menu glass" role="menu" ref={panelRef}>
                <div className="account-menu-head">
                  <Avatar name={name} url={avatarUrl} size={48} />
                  <div>
                    <strong>{name ?? "Your account"}</strong>
                    <small className="muted">{email}</small>
                  </div>
                </div>

                <dl className="account-details">
                  {details.map(([label, value]) => (
                    <div key={label}>
                      <dt>{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>

                <div className="account-actions">
                  {onEditProfile && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      role="menuitem"
                      onClick={() => {
                        setOpen(false);
                        onEditProfile();
                      }}
                    >
                      Edit profile
                    </button>
                  )}
                  <button type="button" className="btn" role="menuitem" onClick={signOut}>
                    Sign out
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
    </BrandBar>
  );
}
