import { useEffect, useRef, useState } from "react";

/**
 * Reveal `target` smoothly, regardless of how chunky the source stream is.
 * Network SSE tokens arrive in uneven bursts; this advances the shown length
 * toward the full text at a steady per-frame rate so text flows evenly. When
 * `streaming` turns false it snaps to the full text so nothing is left hidden.
 */
export function useSmoothText(target: string, streaming: boolean): string {
  const [shown, setShown] = useState(target);
  const shownLenRef = useRef(target.length);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    // Not streaming (or shrunk/reset): show everything immediately.
    if (!streaming || target.length < shownLenRef.current) {
      shownLenRef.current = target.length;
      setShown(target);
      return;
    }

    const tick = () => {
      const remaining = target.length - shownLenRef.current;
      if (remaining <= 0) {
        rafRef.current = null;
        return;
      }
      // Reveal ~2.5% of the backlog per frame (min 1 char) so long bursts
      // catch up quickly but short ones still animate.
      const step = Math.max(1, Math.ceil(remaining * 0.025));
      shownLenRef.current = Math.min(target.length, shownLenRef.current + step);
      setShown(target.slice(0, shownLenRef.current));
      rafRef.current = requestAnimationFrame(tick);
    };

    if (rafRef.current == null) rafRef.current = requestAnimationFrame(tick);
    return () => {
      if (rafRef.current != null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [target, streaming]);

  return shown;
}
