import { useEffect, useState } from "react";
import { useTheme } from "../theme/ThemeProvider";

/** How far the page can scroll before the switch tucks itself away. */
const HIDE_AFTER_PX = 24;

/**
 * Floating light/dark switch, pinned to the bottom-left corner.
 * It fades away while the page is scrolled down and returns at the top.
 */
export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const [hidden, setHidden] = useState(false);
  const isDark = theme === "dark";

  useEffect(() => {
    const update = () => setHidden(window.scrollY > HIDE_AFTER_PX);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      aria-label="Dark mode"
      aria-hidden={hidden}
      tabIndex={hidden ? -1 : 0}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className={`theme-switch glass${hidden ? " is-hidden" : ""}`}
      onClick={toggleTheme}
    >
      <span className="theme-switch-knob" aria-hidden="true">
        {isDark ? <MoonIcon /> : <SunIcon />}
      </span>
    </button>
  );
}

function SunIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.5v2M12 19.5v2M4.6 4.6l1.4 1.4M18 18l1.4 1.4M2.5 12h2M19.5 12h2M4.6 19.4L6 18M18 6l1.4-1.4" />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor">
      <path d="M20.5 14.6A8.5 8.5 0 1 1 9.4 3.5a7 7 0 0 0 11.1 11.1z" />
    </svg>
  );
}
