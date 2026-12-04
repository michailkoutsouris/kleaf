import { useLayoutEffect, useRef } from "react";

// The gate's backdrop: a mosaic of rounded tiles on a grid whose cell is half
// the panel's width, so the panel always sits on its seams. Every screen has
// its own way of splitting the cells (`pattern`). The canvas stays mounted for
// the gate's whole life and plays its own changes:
//
// - the first time it is shown, the tiles arrive in a ripple from the panel;
// - when the pattern changes, each cell that differs flips from its old tiles
//   to its new ones, the flips rippling out from the panel (or in toward it,
//   on the way back), while cells that split the same way stay still;
// - while the panel changes height, the grid follows its top edge frame by
//   frame, so panel and mosaic move as one piece.
//
// Reduced motion draws the final state at once.

/** A tile inside one cell, in cell units (the cell is 1 by 1). */
type Tile = { x: number; y: number; size: number; hatched: boolean };
type Cell = { signature: string; tiles: Tile[] };

const DEPTHS = [0, 2, 1, 0, 3, 1, 2, 4, 0];
const cells = new Map<string, Cell>();

/** How `pattern` splits the cell at `col`, `row`: a quadtree, a few tiles hatched. */
function cellOf(col: number, row: number, pattern: number): Cell {
  const key = `${pattern}:${col}:${row}`;
  const known = cells.get(key);
  if (known) return known;
  const seed = (((col * 37 + row * 53 + col * row * 7 + pattern * 41) % 97) + 97) % 97;
  const tiles: Tile[] = [];
  const split = (x: number, y: number, size: number, depth: number, branchSeed: number, hatched: boolean) => {
    if (depth === 0) return void tiles.push({ x, y, size, hatched });
    const half = size / 2;
    for (let i = 0; i < 4; i++) {
      const branch = (branchSeed * 7 + i * 13 + depth) % 31;
      const next = depth === 4 || branch % 3 !== 0 ? depth - 1 : 0;
      split(x + (i % 2) * half, y + Math.floor(i / 2) * half, half, next, branch, hatched && i === 0);
    }
  };
  split(0, 0, 1, DEPTHS[seed % 9], seed, seed % 11 === 0);
  const cell = { signature: tiles.map((tile) => `${tile.x},${tile.y},${tile.size},${tile.hatched ? 1 : 0}`).join(";"), tiles };
  cells.set(key, cell);
  return cell;
}

const clamp = (value: number) => Math.max(0, Math.min(1, value));
const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeIn = (t: number) => t ** 3;

/** A motion token (`--dur-slow`) in milliseconds, so the canvas keeps time with the CSS. */
export function motionMs(token: string, fallback: number): number {
  const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  const ms = value.endsWith("ms") ? parseFloat(value) : value.endsWith("s") ? parseFloat(value) * 1000 : NaN;
  return Number.isFinite(ms) ? ms : fallback;
}

export const prefersReducedMotion = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;

type Change = { from: number | null; start: number; flip: number; spread: number; inward: boolean };

export function GateBackdrop({
  pattern,
  direction,
  active,
}: {
  pattern: number;
  /** 1 going forward (the ripple runs outward), -1 going back (it runs inward). */
  direction: 1 | -1;
  /** False until the first screen is known: nothing is drawn, then the tiles arrive. */
  active: boolean;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const state = useRef<{ shown: number | null; change: Change | null; frame: number; paint: ((now: number) => void) | null }>({
    shown: null,
    change: null,
    frame: 0,
    paint: null,
  });

  // The painter, bound to the canvas once.
  useLayoutEffect(() => {
    const canvas = ref.current;
    const frame = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    // The panel the grid hangs from: a later sibling, so found in the frame (its ref is not set yet).
    const form = frame?.querySelector<HTMLElement>(".kleaf-unlock-panel");
    if (!canvas || !frame || !ctx || !form) return;
    const current = state.current;
    let palette: { grid: string; surface: string; hatch: string } | null = null;

    const draw = (cell: Cell, x: number, y: number, size: number, alpha: number, scale: number) => {
      if (alpha <= 0 || !palette) return;
      ctx.globalAlpha = alpha;
      for (const tile of cell.tiles) {
        const side = tile.size * size - 1;
        const inset = (side * (1 - scale)) / 2;
        const left = x + tile.x * size + 0.5 + inset;
        const top = y + tile.y * size + 0.5 + inset;
        const edge = side * scale;
        ctx.beginPath();
        ctx.roundRect(left, top, edge, edge, Math.min(8, (tile.size * size) / 5));
        ctx.fillStyle = palette.surface;
        ctx.fill();
        if (!tile.hatched) continue;
        ctx.save();
        ctx.clip();
        ctx.strokeStyle = palette.hatch;
        ctx.beginPath();
        for (let offset = -edge; offset < edge; offset += 7) {
          ctx.moveTo(left + offset, top);
          ctx.lineTo(left + offset + edge, top + edge);
        }
        ctx.stroke();
        ctx.restore();
      }
      ctx.globalAlpha = 1;
    };

    const paint = (now: number) => {
      const bounds = canvas.getBoundingClientRect();
      const { width, height } = bounds;
      const density = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(width * density);
      const h = Math.round(height * density);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      if (!palette) {
        const style = getComputedStyle(canvas);
        palette = {
          grid: style.getPropertyValue("--unlock-grid").trim(),
          surface: style.getPropertyValue("--unlock-surface").trim(),
          hatch: style.getPropertyValue("--unlock-hatch").trim(),
        };
      }
      ctx.setTransform(density, 0, 0, density, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const box = form.getBoundingClientRect();
      const size = box.width / 2;
      if (current.shown === null || !size) return;
      ctx.fillStyle = palette.grid;
      ctx.fillRect(0, 0, width, height);

      // The grid hangs from the panel's top-left corner; the ripple spreads from its centre.
      const left = box.left - bounds.left;
      const top = box.top - bounds.top;
      const centerX = left + size;
      const centerY = top + box.height / 2;
      const reach = Math.hypot(Math.max(centerX, width - centerX), Math.max(centerY, height - centerY)) || 1;
      const change = current.change;
      let moving = false;
      for (let col = Math.floor(-left / size); left + col * size < width; col++) {
        for (let row = Math.floor(-top / size); top + row * size < height; row++) {
          const x = left + col * size;
          const y = top + row * size;
          const next = cellOf(col, row, current.shown);
          const previous = change && change.from !== null ? cellOf(col, row, change.from) : null;
          if (!change || previous?.signature === next.signature) {
            draw(next, x, y, size, 1, 1);
            continue;
          }
          const distance = Math.hypot(x + size / 2 - centerX, y + size / 2 - centerY) / reach;
          const t = clamp((now - change.start - (change.inward ? 1 - distance : distance) * change.spread) / change.flip);
          if (t < 1) moving = true;
          if (!previous) {
            // Arriving for the first time: each tile grows into place.
            draw(next, x, y, size, easeOut(t), 0.92 + 0.08 * easeOut(t));
            continue;
          }
          // A flip: the old tiles sink away, then the new ones settle in.
          const out = easeIn(clamp(t / 0.45));
          const settle = easeOut(clamp((t - 0.4) / 0.6));
          draw(previous, x, y, size, 1 - out, 1 - 0.06 * out);
          draw(next, x, y, size, settle, 0.94 + 0.06 * settle);
        }
      }
      if (!moving) current.change = null;
    };

    const tick = (now: number) => {
      paint(now);
      current.frame = current.change ? requestAnimationFrame(tick) : 0;
    };
    // One call draws a frame, and keeps drawing while a change is under way.
    current.paint = (now) => {
      cancelAnimationFrame(current.frame);
      tick(now);
    };
    current.paint(performance.now());

    const resize = new ResizeObserver(() => current.paint?.(performance.now()));
    resize.observe(frame);
    resize.observe(form);
    // The theme changed: read the colours again.
    const theme = new MutationObserver(() => {
      palette = null;
      current.paint?.(performance.now());
    });
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      cancelAnimationFrame(current.frame);
      current.paint = null;
      resize.disconnect();
      theme.disconnect();
    };
  }, []);

  // What to show changed: start the arrival or the flip.
  useLayoutEffect(() => {
    const current = state.current;
    if (!active || current.shown === pattern) return;
    const from = current.shown;
    current.shown = pattern;
    current.change = prefersReducedMotion()
      ? null
      : {
          from,
          start: performance.now(),
          flip: motionMs("--dur-slow", 320),
          spread: motionMs("--dur-slow", 320) * (from === null ? 1.5 : 1.15),
          inward: direction < 0 && from !== null,
        };
    current.paint?.(performance.now());
  }, [active, pattern, direction]);

  return <canvas ref={ref} aria-hidden="true" className="kleaf-unlock-lines" />;
}
