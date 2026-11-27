// Spatial continuity for surfaces that open in the middle of the window: a
// dialog starts a little toward whatever opened it (the button pressed, or the
// control Enter was pressed on) and settles in the centre. The dialog's CSS
// reads the offset as --korvin-from-x / --korvin-from-y (index.css, "Motion").
let last: { x: number; y: number; at: number } | null = null;

if (typeof window !== "undefined") {
  window.addEventListener(
    "pointerdown",
    (event) => {
      last = { x: event.clientX, y: event.clientY, at: Date.now() };
    },
    { capture: true, passive: true },
  );
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      const rect = (document.activeElement as HTMLElement | null)?.getBoundingClientRect?.();
      if (rect) last = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, at: Date.now() };
    },
    { capture: true, passive: true },
  );
}

/** How recent an interaction must be to count as what opened the surface. */
const RECENT_MS = 800;
/** The share of the way to the trigger the surface starts from, and its cap in pixels. */
const SHARE = 0.08;
const MAX_OFFSET = 36;

const clamp = (value: number) => Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, value));

/** The offset from the window's centre a surface opening now should start at, or null with nothing to start from. */
export function openedFromOffset(): { x: number; y: number } | null {
  if (!last || Date.now() - last.at > RECENT_MS) return null;
  return {
    x: clamp((last.x - window.innerWidth / 2) * SHARE),
    y: clamp((last.y - window.innerHeight / 2) * SHARE),
  };
}

/** A ref callback that points a just-mounted surface at what opened it. */
export function setOpenedFrom(node: HTMLElement | null) {
  const offset = node ? openedFromOffset() : null;
  if (!node || !offset) return;
  node.style.setProperty("--korvin-from-x", `${offset.x.toFixed(1)}px`);
  node.style.setProperty("--korvin-from-y", `${offset.y.toFixed(1)}px`);
}
