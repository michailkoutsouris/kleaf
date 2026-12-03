import { useLayoutEffect, useRef } from "react";

/** GlideSelect's moving highlight, driven by the existing menu's active row. */
export function GlideHighlight() {
  const ref = useRef<HTMLSpanElement>(null);

  useLayoutEffect(() => {
    const pill = ref.current;
    const list = pill?.parentElement;
    if (!pill || !list) return;

    function update() {
      if (!pill || !list) return;
      const row = list.querySelector<HTMLElement>(
        '.korvin-option:is([data-highlighted], [data-selected="true"]):not([aria-disabled="true"], [data-disabled]:not([data-disabled="false"]))',
      );
      if (!row) {
        delete list.dataset.glideActive;
        return;
      }
      const frame = list.getBoundingClientRect();
      const bounds = row.getBoundingClientRect();
      const scaleX = (frame.width / list.offsetWidth) || 1;
      const scaleY = (frame.height / list.offsetHeight) || 1;
      const x = (bounds.left - frame.left) / scaleX + list.scrollLeft - list.clientLeft;
      const y = (bounds.top - frame.top) / scaleY + list.scrollTop - list.clientTop;
      pill.style.width = `${row.offsetWidth}px`;
      pill.style.height = `${row.offsetHeight}px`;
      pill.style.transform = `translate(${x}px, ${y}px)`;
      list.dataset.glideActive = "";
    }

    const observer = new MutationObserver(update);
    observer.observe(list, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["data-highlighted", "data-selected", "aria-disabled", "data-disabled"],
    });
    const resize = new ResizeObserver(update);
    resize.observe(list);
    update();
    return () => {
      observer.disconnect();
      resize.disconnect();
      delete list.dataset.glideActive;
    };
  }, []);

  return <span ref={ref} className="korvin-glide-highlight" aria-hidden="true" />;
}
