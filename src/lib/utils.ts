import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// The theme's own utilities (tailwind.config.ts), so a later class of the same
// kind replaces them and nothing else does: without this, `text-control` would
// read as a text colour, `border-hairline` as a border colour and
// `shadow-action` as a shadow colour, and be dropped beside one.
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": ["text-control", "text-micro", "text-mini", "text-figure", "text-title"],
      "border-w": ["border-hairline"],
      "border-w-x": ["border-x-hairline"],
      "border-w-y": ["border-y-hairline"],
      "border-w-t": ["border-t-hairline"],
      "border-w-r": ["border-r-hairline"],
      "border-w-b": ["border-b-hairline"],
      "border-w-l": ["border-l-hairline"],
      shadow: ["shadow-action"],
      tracking: ["tracking-body", "tracking-heading", "tracking-display", "tracking-mono"],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
