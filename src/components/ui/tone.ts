/**
 * What a colour means: a status, never a module. The one vocabulary for
 * badges, alerts, action menus, metric tiles, charts, status dots and notice
 * text. `info` is the accent (the one status that matters in a list, the step
 * that moves a record on); `neutral` is no status at all.
 */
export type Tone = "neutral" | "info" | "success" | "warning" | "danger";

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
