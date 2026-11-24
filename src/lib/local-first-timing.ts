type TimingState = {
  start: number;
  last: number;
};

type TimingLabelState = {
  windowStart: number;
  emitted: number;
  suppressed: number;
};

type TimingGlobal = typeof globalThis & {
  __LMKORVIN_LOCAL_FIRST_TIMING__?: TimingState;
  __LMKORVIN_LOCAL_FIRST_DEBUG__?: boolean;
  __LMKORVIN_LOCAL_FIRST_TIMING_LABELS__?: Map<string, TimingLabelState>;
};

const MAX_DEBUG_LOGS_PER_LABEL_PER_SECOND = 5;

function isLocalFirstTimingEnabled() {
  const timingGlobal = globalThis as TimingGlobal;
  if (timingGlobal.__LMKORVIN_LOCAL_FIRST_DEBUG__) {
    return true;
  }

  try {
    return (
      typeof window !== "undefined" &&
      window.localStorage.getItem("korvin_local_first_debug") === "1"
    );
  } catch {
    return import.meta.env.DEV || import.meta.env.MODE === "test";
  }
}

export function markLocalFirstTiming(
  label: string,
  detail?: Record<string, unknown>,
) {
  if (!isLocalFirstTimingEnabled() || typeof console === "undefined") {
    return;
  }

  const now =
    typeof performance !== "undefined" && typeof performance.now === "function"
      ? performance.now()
      : Date.now();
  const timingGlobal = globalThis as TimingGlobal;
  const state =
    timingGlobal.__LMKORVIN_LOCAL_FIRST_TIMING__ ??
    (timingGlobal.__LMKORVIN_LOCAL_FIRST_TIMING__ = {
      start: now,
      last: now,
    });
  const elapsed = Math.round(now - state.start);
  const delta = Math.round(now - state.last);
  state.last = now;
  const labels =
    timingGlobal.__LMKORVIN_LOCAL_FIRST_TIMING_LABELS__ ??
    (timingGlobal.__LMKORVIN_LOCAL_FIRST_TIMING_LABELS__ = new Map());
  const labelState =
    labels.get(label) ??
    ({
      windowStart: now,
      emitted: 0,
      suppressed: 0,
    } satisfies TimingLabelState);
  if (now - labelState.windowStart >= 1_000) {
    if (labelState.suppressed > 0) {
      console.debug("[local-first]", `${label} suppressed`, {
        elapsed,
        delta,
        count: labelState.suppressed,
      });
    }
    labelState.windowStart = now;
    labelState.emitted = 0;
    labelState.suppressed = 0;
  }
  labels.set(label, labelState);

  if (labelState.emitted >= MAX_DEBUG_LOGS_PER_LABEL_PER_SECOND) {
    labelState.suppressed += 1;
    return;
  }
  labelState.emitted += 1;

  console.debug("[local-first]", label, {
    elapsed,
    delta,
    ...(detail ?? {}),
  });
}
