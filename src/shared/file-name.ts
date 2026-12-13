/**
 * The one way an export is named: the title as written (letters of any
 * script kept, so Greek titles stay Greek), without the characters a file
 * name can't hold on Windows, macOS or Linux.
 */
export function fileName(title: string, extension: string): string {
  const base = title
    .replace(/[\\/:*?"<>|\p{Cc}]/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .join(" ")
    // Windows drops a trailing dot, and a leading one hides the file elsewhere.
    .replace(/^\.+|\.+$/g, "");
  return `${base || "kleaf"}.${extension}`;
}
