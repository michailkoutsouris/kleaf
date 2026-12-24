import { useRef, type KeyboardEvent } from "react";
import { flushSync } from "react-dom";

/** A scanner is through with a key in less; a finger needs longer just to let one go. */
const SCANNER_KEY_MS = 30;
/** Keys further apart than this were not typed in one go. */
const PAUSE_MS = 100;

/** Keys typed in one go, from the first: what the field held before it, and whether one went down with the last still held. */
const startKeys = (before: string, start: number) => ({ before, start, last: start, typed: "", held: "", rolled: false, isScan: false });

/**
 * Keeps a barcode out of a number field: a scanner types into whatever has the
 * cursor, and its Enter would save the digits as the number. The keys tell,
 * since the field drops a code's letters and joins its digits to a number
 * already there. A scan is typed faster than hands can, each key let go before
 * the next (fingers that roll over a few keys overlap them); a slower scanner
 * is known by its code (`isBarcode`). The field then gets back what it held,
 * selected, through `onScan`.
 */
export function useScanGuard({ isBarcode, onScan }: { isBarcode: (typed: string) => boolean; onScan: (before: string) => void }) {
  const run = useRef(startKeys("", -Infinity));
  return {
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => {
      // The events' own time: a busy window handles a person's keys late and all at once.
      const { key, code, timeStamp, currentTarget: input } = event;
      // Shift and the like come between a scanner's characters; a key held down repeats at a scanner's pace.
      if ((key.length > 1 && key !== "Enter") || event.repeat) return;
      if (timeStamp - run.current.last > PAUSE_MS) run.current = startKeys(input.value, timeStamp);
      const keys = run.current;
      // As many as there are characters before this key.
      const gaps = keys.typed.length;
      if (key !== "Enter") keys.typed += key;
      keys.rolled ||= keys.held !== "";
      keys.held = code;
      keys.last = timeStamp;
      // It ends what was typed, a scan too: the next key starts anew, however soon.
      if (key === "Enter") run.current = startKeys("", -Infinity);

      const isFast = gaps > 0 && (timeStamp - keys.start) / gaps < SCANNER_KEY_MS && (gaps > 3 || !keys.rolled);
      if (!keys.isScan && !isFast && !isBarcode(keys.typed)) return;
      event.preventDefault();
      if (keys.isScan) return;
      keys.isScan = true;
      flushSync(() => onScan(keys.before));
      input.select();
    },
    onKeyUp: (event: KeyboardEvent<HTMLInputElement>) => {
      if (event.code === run.current.held) run.current.held = "";
    },
  };
}
