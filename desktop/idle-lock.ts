// Locks the business file after a period with no input in any window (spec
// story 27). The main process arms it on unlock, touches it on every input
// event, and disarms it on lock. The period is the idle-period setting.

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
