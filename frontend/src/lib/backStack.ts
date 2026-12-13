import { useEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";

/**
 * Back button / back swipe closes the panel on top (a review, a form, Jarvis)
 * before leaving the page, like a phone app.
 *
 * Opening a panel adds one step to the browser history (same address).
 * Back removes that step, and we close the panel. Closing a panel with its own
 * button removes the step quietly, so history never piles up.
 */
type Entry = { id: number; close: () => void };

const open: Entry[] = [];
let quietBacks = 0; // history steps we removed ourselves: not a user's Back
let nextId = 1;
const watchers = new Set<() => void>(); // see useCanGoBack
const changed = () => watchers.forEach((notify) => notify());

if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    if (quietBacks > 0) {
      quietBacks -= 1;
    } else {
      open.pop()?.close();
    }
    changed();
  });
}

export function useBackToClose(isOpen: boolean, close: () => void) {
  const closeRef = useRef(close);
  closeRef.current = close;

  useEffect(() => {
    if (!isOpen) return;
    const entry: Entry = { id: nextId++, close: () => closeRef.current() };
    open.push(entry);
    window.history.pushState({ ...window.history.state, enolPanel: entry.id }, "");
    changed();

    return () => {
      const index = open.indexOf(entry);
      if (index === -1) return; // already closed by Back
      open.splice(index, 1);
      // Closed by its own button: drop our history step. If the page has moved on
      // (e.g. signed out), the step is no longer on top, so leave history alone.
      if (window.history.state?.enolPanel === entry.id) {
        quietBacks += 1;
        window.history.back();
      }
      changed();
    };
  }, [isOpen]);
}

/**
 * True when Back stays inside the app: a panel is open, or there is an earlier
 * page of ours (React Router numbers its pages; 0 is where this visit began).
 */
export function useCanGoBack(): boolean {
  const location = useLocation();
  const check = () => open.length > 0 || (window.history.state?.idx ?? 0) > 0;
  const [canGoBack, setCanGoBack] = useState(check);

  useEffect(() => {
    const update = () => setCanGoBack(check());
    update();
    watchers.add(update);
    return () => {
      watchers.delete(update);
    };
  }, [location.key]);

  return canGoBack;
}
