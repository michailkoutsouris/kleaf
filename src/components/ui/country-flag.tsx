import { cn } from "@/lib/utils";

/**
 * A country's flag, drawn as the flag emoji of its ISO 3166 alpha-2 code, so
 * nothing is fetched: the app is offline. A system with no flag emoji
 * (Windows) shows the code's two letters instead.
 */
export function CountryFlag({ code, className }: { code: string; className?: string }) {
  // The regional-indicator letters A-Z sit 0x1F1A5 above the Latin capitals.
  const flag = String.fromCodePoint(...[...code.toUpperCase()].map((letter) => 0x1f1a5 + letter.charCodeAt(0)));
  return (
    <span
      aria-hidden="true"
      data-country={code.toLowerCase()}
      className={cn("inline-flex h-5 min-w-5 shrink-0 items-center justify-center text-base leading-none", className)}
    >
      {flag}
    </span>
  );
}
