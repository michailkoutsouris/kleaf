// An email draft as a mailto: link, for the person's own mail app: the desktop
// shell opens it (desktop/email-draft.ts), the dev web build follows it.

// One plain address with a dotted domain, and no characters that would start
// another mailto field. The service's email argument and every form check it too.
const ADDRESS = /^[^\s@?&#,;:%<>"]+@[^\s@?&#,;:%<>"]+\.[^\s@?&#,;:%<>".]+$/;

/** Is `text` one plain email address? */
export const isEmailAddress = (text: string) => ADDRESS.test(text);

/** `to` when it is one plain address, else "" (the person fills it in their mail app). */
export const emailAddress = (to: string) => (isEmailAddress(to.trim()) ? to.trim() : "");

const encode = (text: string) => encodeURIComponent(text.replace(/\r?\n/g, "\r\n"));

export const mailtoUrl = ({ to, subject, body }: { to: string; subject: string; body: string }) =>
  `mailto:${emailAddress(to)}?subject=${encode(subject)}&body=${encode(body)}`;
