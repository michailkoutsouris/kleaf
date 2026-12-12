// An email draft as a mailto: link, for the person's own mail app: the desktop
// shell opens it (desktop/email-draft.ts), the dev web build follows it.

// One plain address: no characters that would start another mailto field.
const ADDRESS = /^[^\s@?&#,;:%<>"]+@[^\s@?&#,;:%<>"]+$/;

/** `to` when it is one plain address, else "" (the person fills it in their mail app). */
export const emailAddress = (to: string) => (ADDRESS.test(to.trim()) ? to.trim() : "");

const encode = (text: string) => encodeURIComponent(text.replace(/\r?\n/g, "\r\n"));

export const mailtoUrl = ({ to, subject, body }: { to: string; subject: string; body: string }) =>
  `mailto:${emailAddress(to)}?subject=${encode(subject)}&body=${encode(body)}`;
