const PERF_PREFIX = "[perf]";
const isPerfEnabled =
  import.meta.env.DEV || import.meta.env.VITE_ENABLE_PERF_MARKS === "true";

function getMarkName(name: string, phase: "start" | "end") {
  return `korvin:${name}:${phase}`;
}

export function markInteractionStart(name: string) {
  if (!isPerfEnabled || typeof performance === "undefined") {
    return;
  }

  performance.mark(getMarkName(name, "start"));
}

export function markInteractionEnd(name: string) {
  if (!isPerfEnabled || typeof performance === "undefined") {
    return;
  }

  const startMark = getMarkName(name, "start");
  const endMark = getMarkName(name, "end");
  const measureName = `korvin:${name}`;

  performance.mark(endMark);

  try {
    performance.measure(measureName, startMark, endMark);
    const duration = performance.getEntriesByName(measureName).at(-1)?.duration;
    if (duration !== undefined) {
      console.debug(`${PERF_PREFIX} ${name}: ${duration.toFixed(1)}ms`);
    }
  } finally {
    performance.clearMarks(startMark);
    performance.clearMarks(endMark);
    performance.clearMeasures(measureName);
  }
}

export function markInteractionEndSoon(name: string) {
  if (!isPerfEnabled) {
    return;
  }

  if (typeof requestAnimationFrame === "function") {
    requestAnimationFrame(() => markInteractionEnd(name));
    return;
  }

  setTimeout(() => markInteractionEnd(name), 0);
}

export async function measureAsync<T>(name: string, fn: () => Promise<T>) {
  markInteractionStart(name);
  try {
    return await fn();
  } finally {
    markInteractionEnd(name);
  }
}
