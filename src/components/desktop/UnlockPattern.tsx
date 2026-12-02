import { createContext, useContext, useLayoutEffect, useRef, type MutableRefObject, type ReactNode } from "react";

interface PatternSnapshot {
  canvas: HTMLCanvasElement;
  bounds: DOMRect;
}

const PreviousPattern = createContext<MutableRefObject<PatternSnapshot | null> | null>(null);

export function PatternTransitionProvider({ children }: { children: ReactNode }) {
  const snapshot = useRef<PatternSnapshot | null>(null);
  return <PreviousPattern.Provider value={snapshot}>{children}</PreviousPattern.Provider>;
}

/** Only the painted grid carries over. The outgoing form unmounts immediately. */
export function OutgoingPattern({ dashboard = false }: { dashboard?: boolean }) {
  const previous = useContext(PreviousPattern);
  const host = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const snapshot = previous?.current;
    if (!previous || !snapshot || !host.current) return;
    previous.current = null;
    const { bounds, canvas } = snapshot;
    const origin = host.current.getBoundingClientRect();
    canvas.style.cssText = `left:${bounds.left - origin.left}px;top:${bounds.top - origin.top}px;width:${bounds.width}px;height:${bounds.height}px`;
    host.current.append(canvas);
    const remove = () => canvas.remove();
    canvas.addEventListener("animationend", remove, { once: true });
    canvas.addEventListener("animationcancel", remove, { once: true });
    return () => {
      canvas.removeEventListener("animationend", remove);
      canvas.removeEventListener("animationcancel", remove);
      remove();
    };
  }, [previous]);
  return <div ref={host} aria-hidden="true" className="korvin-outgoing-pattern" data-dashboard={dashboard || undefined} />;
}

/** Construction grid drawn only when the layout changes. */
export function UnlockPattern({ pattern }: { pattern: number }) {
  const ref = useRef<HTMLCanvasElement>(null);

  const previous = useContext(PreviousPattern);
  useLayoutEffect(() => {
    const canvas = ref.current;
    const frame = canvas?.parentElement;
    const ctx = canvas?.getContext("2d");
    const panel = frame?.querySelector(".korvin-unlock-panel");
    if (!canvas || !frame || !ctx || !panel) return;

    function draw() {
      if (!canvas || !ctx || !panel) return;
      const bounds = canvas.getBoundingClientRect();
      const { width, height } = bounds;
      const scale = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(width * scale);
      const h = Math.round(height * scale);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.setTransform(scale, 0, 0, scale, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const form = panel.getBoundingClientRect();
      const cell = form.width / 2;
      if (!cell) return;
      const left = form.left - bounds.left;
      const top = form.top - bounds.top;
      const reservedRows = Math.round(form.height / cell);
      const palette = getComputedStyle(canvas);
      const grid = palette.getPropertyValue("--unlock-grid").trim();
      const surface = palette.getPropertyValue("--unlock-surface").trim();
      const hatch = palette.getPropertyValue("--unlock-hatch").trim();
      ctx.fillStyle = grid;
      ctx.fillRect(0, 0, width, height);

      const panelStyle = getComputedStyle(panel);
      ctx.beginPath();
      ctx.roundRect(left, top, form.width, form.height, parseFloat(panelStyle.borderTopLeftRadius));
      ctx.fillStyle = panelStyle.backgroundColor;
      ctx.fill();

      // Paint only the final tiles. The exposed grid surface forms a single
      // seam, including where two small tiles meet one larger tile.
      const tile = (x: number, y: number, size: number, depth: number, seed: number, hatched: boolean) => {
        if (depth > 0) {
          const half = size / 2;
          for (let i = 0; i < 4; i++) {
            const branch = (seed * 7 + i * 13 + depth) % 31;
            const nextDepth = depth === 4 || branch % 3 !== 0 ? depth - 1 : 0;
            tile(x + (i % 2) * half, y + Math.floor(i / 2) * half, half, nextDepth, branch, hatched && i === 0);
          }
          return;
        }
        ctx.beginPath();
        ctx.roundRect(x + 0.5, y + 0.5, size - 1, size - 1, Math.min(8, size / 5));
        ctx.fillStyle = surface;
        ctx.fill();
        if (hatched) {
          ctx.save();
          ctx.clip();
          ctx.strokeStyle = hatch;
          ctx.beginPath();
          for (let offset = -size; offset < size; offset += 7) {
            ctx.moveTo(x + offset, y);
            ctx.lineTo(x + offset + size, y + size);
          }
          ctx.stroke();
          ctx.restore();
        }
      };
      for (let col = Math.floor(-left / cell); left + col * cell < width; col++) {
        for (let row = Math.floor(-top / cell); top + row * cell < height; row++) {
          if (col >= 0 && col < 2 && row >= 0 && row < reservedRows) continue;
          const x = left + col * cell;
          const y = top + row * cell;
          const seed = ((col * 37 + row * 53 + col * row * 7 + pattern * 41) % 97 + 97) % 97;
          const depth = [0, 2, 1, 0, 3, 1, 2, 4, 0][seed % 9];
          tile(x, y, cell, depth, seed, seed % 11 === 0);
        }
      }
    }

    draw();
    const observer = new ResizeObserver(draw);
    observer.observe(frame);
    observer.observe(panel);
    const themeObserver = new MutationObserver(draw);
    themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => {
      observer.disconnect();
      themeObserver.disconnect();
      if (previous && !window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        previous.current = { canvas, bounds: canvas.getBoundingClientRect() };
      }
    };
  }, [pattern, previous]);

  return <canvas ref={ref} aria-hidden="true" className="korvin-unlock-lines" />;
}
