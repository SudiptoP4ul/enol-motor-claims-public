import { useEffect, useState } from "react";
import { useAuth } from "../auth/AuthProvider";
import { Logo } from "./Logo";
import "./SplashScreen.css";

const MIN_DURATION_MS = 2200;
const FADE_OUT_MS = 350;

/**
 * Shown on every full page load (first visit, refresh, returning from Google).
 * Stays up for at least MIN_DURATION_MS and until we know who is signed in.
 */
export function SplashScreen({ onFinished }: { onFinished: () => void }) {
  const { loading } = useAuth();
  const [minTimePassed, setMinTimePassed] = useState(false);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setMinTimePassed(true), MIN_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (!minTimePassed || loading) return;
    setLeaving(true);
    const timer = window.setTimeout(onFinished, FADE_OUT_MS);
    return () => window.clearTimeout(timer);
  }, [minTimePassed, loading, onFinished]);

  return (
    <div className={`splash${leaving ? " splash-leaving" : ""}`} role="img" aria-label="Aviva – ENOL Motor Claims">
      <div className="splash-content">
        <div className="splash-logo">
          <Logo height={64} tone="navy" />
        </div>
        <p className="splash-subtitle">ENOL - Motor Claims</p>
      </div>
    </div>
  );
}
