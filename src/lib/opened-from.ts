// Spatial continuity for surfaces that open in the middle of the window: a
// dialog starts a little toward whatever opened it (the button pressed, or the
// control Enter was pressed on) and settles in the centre. The dialog's CSS
// reads the offset as --kleaf-from-x / --kleaf-from-y (index.css, "Motion").
import { recentOpener } from "./opener";

/** The share of the way to the trigger the surface starts from, and its cap in pixels. */
const SHARE = 0.08;
const MAX_OFFSET = 36;

const clamp = (value: number) => Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, value));

/** The offset from the window's centre a surface opening now should start at, or null with nothing to start from. */
export function openedFromOffset(): { x: number; y: number } | null {
  const last = recentOpener();
  if (!last) return null;
  return {
    x: clamp((last.x - window.innerWidth / 2) * SHARE),
    y: clamp((last.y - window.innerHeight / 2) * SHARE),
  };
}

/** A ref callback that points a just-mounted surface at what opened it. */
export function setOpenedFrom(node: HTMLElement | null) {
  const offset = node ? openedFromOffset() : null;
  if (!node || !offset) return;
  node.style.setProperty("--kleaf-from-x", `${offset.x.toFixed(1)}px`);
  node.style.setProperty("--kleaf-from-y", `${offset.y.toFixed(1)}px`);
}
