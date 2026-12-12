import type { Tone } from "@/shared/vocabulary";

/**
 * The colours of a Tone (src/shared/vocabulary.ts: what a colour means, a
 * status and never a module) for badges, alerts, action menus, metric tiles,
 * charts, status dots and notice text.
 */
export type { Tone };

/** A tinted chip or box: the `.kleaf-tone-*` classes in index.css. */
export const TONE_TINT: Record<Tone, string> = {
  neutral: "kleaf-tone-neutral",
  info: "kleaf-tone-info",
  success: "kleaf-tone-success",
  warning: "kleaf-tone-warning",
  danger: "kleaf-tone-danger",
};

/** Text or an icon in the tone's colour, on any surface. */
export const TONE_TEXT: Record<Tone, string> = {
  neutral: "text-muted-foreground",
  info: "text-accent-text",
  success: "text-success",
  warning: "text-warning-foreground",
  danger: "text-destructive",
};

/** A solid mark in the tone: a status dot, a light, a bar. */
export const TONE_FILL: Record<Tone, string> = {
  neutral: "bg-muted-foreground/50",
  info: "bg-accent-ink",
  success: "bg-success-solid",
  warning: "bg-warning-solid",
  danger: "bg-destructive",
};
