// Locks the business file after a period with no input in any window (spec
// story 27). The main process arms it on unlock, touches it on every input
// the person makes (isPersonInput), and disarms it on lock. The period is the
// idle-period setting.

export function createIdleLock(periodMs: number, onIdle: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let armed = false;
  const restart = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      armed = false;
      onIdle();
    }, periodMs);
  };
  return {
    arm() {
      armed = true;
      restart();
    },
    touch() {
      if (armed) restart();
    },
    disarm() {
      armed = false;
      clearTimeout(timer);
    },
    /** A new period applies at once: a running countdown starts again with it. */
    setPeriod(ms: number) {
      periodMs = ms;
      if (armed) restart();
    },
  };
}

const POINTER_PASSES = new Set(["mouseMove", "mouseEnter", "mouseLeave"]);

/**
 * Whether an input event is the person's. A window opening, closing or moving
 * over a resting pointer also sends the window beneath pointer moves and
 * leaves, with no movement: those must not postpone the lock.
 */
export const isPersonInput = (input: { type: string; movementX?: number; movementY?: number }) =>
  !POINTER_PASSES.has(input.type) || Boolean(input.movementX || input.movementY);
