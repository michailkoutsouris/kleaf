import { useDeferredValue, useMemo, useState } from "react";

interface DeferredSearchState {
  value: string;
  deferredValue: string;
  normalizedValue: string;
  setValue: (value: string) => void;
  clear: () => void;
}

export function useDeferredSearch(initialValue = ""): DeferredSearchState {
  const [value, setValue] = useState(initialValue);
  const deferredValue = useDeferredValue(value);
  const normalizedValue = useMemo(
    () => deferredValue.trim().toLowerCase(),
    [deferredValue],
  );

  return {
    value,
    deferredValue,
    normalizedValue,
    setValue,
    clear: () => setValue(""),
  };
}
