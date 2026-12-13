import { useEffect, useState } from "react";

/** Touches that start this close to the left edge can become a back swipe. */
const EDGE_PX = 24;
/** Drag this far right (or flick fast) to go back. */
const BACK_AT_PX = 80;
const FLICK_PX_PER_MS = 0.5;

/** Opened from the iPhone home screen, iOS has no back swipe of its own. */
const isHomeScreenApp = () =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true ||
  window.matchMedia("(display-mode: standalone)").matches;

/**
 * iPhone-style back: swipe from the left edge to the right. A small glass arrow
 * follows the finger; letting go past the mark goes back one step (closing the
 * open panel first, see lib/backStack). In Safari the browser does this itself.
 */
export function EdgeSwipeBack() {
  const [pull, setPull] = useState(0); // 0..1, how close to going back

  useEffect(() => {
    let start: { x: number; y: number; t: number } | null = null;
    let tracking = false;

    const onStart = (e: TouchEvent) => {
      const touch = e.touches[0];
      start = isHomeScreenApp() && e.touches.length === 1 && touch.clientX <= EDGE_PX ? { x: touch.clientX, y: touch.clientY, t: e.timeStamp } : null;
      tracking = false;
    };
    const onMove = (e: TouchEvent) => {
      if (!start) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = Math.abs(e.touches[0].clientY - start.y);
      if (!tracking && (dy > 12 && dy > dx)) {
        start = null; // a scroll, not a swipe
        setPull(0);
        return;
      }
      tracking = dx > 8;
      if (tracking) {
        e.preventDefault(); // keep the page still while swiping
        setPull(Math.min(1, dx / BACK_AT_PX));
      }
    };
    const onEnd = (e: TouchEvent) => {
      if (start && tracking) {
        const dx = e.changedTouches[0].clientX - start.x;
        const speed = dx / Math.max(1, e.timeStamp - start.t);
        if (dx >= BACK_AT_PX || (dx > 30 && speed > FLICK_PX_PER_MS)) window.history.back();
      }
      start = null;
      tracking = false;
      setPull(0);
    };

    window.addEventListener("touchstart", onStart, { passive: true });
    window.addEventListener("touchmove", onMove, { passive: false });
    window.addEventListener("touchend", onEnd);
    window.addEventListener("touchcancel", onEnd);
    return () => {
      window.removeEventListener("touchstart", onStart);
      window.removeEventListener("touchmove", onMove);
      window.removeEventListener("touchend", onEnd);
      window.removeEventListener("touchcancel", onEnd);
    };
  }, []);

  if (!pull) return null;
  return (
    <div
      className={`edge-back${pull >= 1 ? " ready" : ""}`}
      style={{ transform: `translate(${-44 + pull * 60}px, -50%)`, opacity: Math.min(1, pull * 1.4) }}
      aria-hidden="true"
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M15 5l-7 7 7 7" />
      </svg>
    </div>
  );
}
