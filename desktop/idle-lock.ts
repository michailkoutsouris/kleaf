// Locks the business file after a period with no input in any window (spec
// story 27). The main process arms it on unlock, touches it on every input
// event, and disarms it on lock.

/** The default idle period. A settings screen for it comes with sleep and screen lock. */
export const IDLE_LOCK_MS = 15 * 60_000;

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
  };
}
