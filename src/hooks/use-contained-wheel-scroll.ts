import * as React from "react";

export function useContainedWheelScroll<T extends HTMLElement>() {
  const scrollRef = React.useRef<T | null>(null);

  const handleWheel = React.useCallback((event: React.WheelEvent<T>) => {
    const element = scrollRef.current;

    if (!element || element.scrollHeight <= element.clientHeight) {
      return;
    }

    element.scrollTop += event.deltaY;
    event.preventDefault();
    event.stopPropagation();
  }, []);

  return {
    scrollRef,
    handleWheel,
  };
}
