import { useLayoutEffect, type RefObject } from "react";

const EDGE = 8; // keep this much space from the screen edge

/**
 * Keeps a dropdown inside the screen: after it opens, measure it and slide it
 * sideways if it would run off the left or right edge (e.g. a wide menu on a phone).
 * The dropdown is positioned with `right`, so we adjust that.
 */
export function useKeepOnScreen(ref: RefObject<HTMLElement | null>, open: boolean) {
  useLayoutEffect(() => {
    const panel = ref.current;
    if (!open || !panel) return;

    const fit = () => {
      panel.style.right = "";
      const anchor = (panel.offsetParent ?? document.body).getBoundingClientRect();
      const right = parseFloat(getComputedStyle(panel).right) || 0;
      // Real size and place, ignoring the opening animation's scale.
      const end = anchor.right - right;
      const start = end - panel.offsetWidth;
      const width = document.documentElement.clientWidth;
      let shift = 0;
      if (start < EDGE) shift = EDGE - start; // too far left: move right
      else if (end > width - EDGE) shift = width - EDGE - end; // too far right: move left
      if (shift) panel.style.right = `${right - shift}px`;
    };

    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [ref, open]);
}
