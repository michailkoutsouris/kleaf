import { describe, expect, it } from "vitest";

import { mailtoUrl } from "../src/shared/mailto";
import { parseEmailDraft } from "./email-draft";

const draft = {
  fileName: "Appointment confirmation APT-1.pdf",
  data: new Uint8Array([37, 80, 68, 70]),
  to: "maria@example.test",
  subject: "Appointment confirmation · Monday 22 July",
  body: "Hello Maria,\n\nYour appointment is confirmed.",
};

describe("an email draft from the window", () => {
  it("keeps only a file name, never a folder, and always saves a PDF", () => {
    expect(parseEmailDraft(draft)).toEqual(draft);
    expect(parseEmailDraft({ ...draft, fileName: "../../.ssh/authorized_keys" })?.fileName).toBe("authorized_keys.pdf");
    expect(parseEmailDraft({ ...draft, fileName: "C:\\Windows\\win.ini" })?.fileName).toBe("win.ini.pdf");
    expect(parseEmailDraft({ ...draft, fileName: "" })?.fileName).toBe("document.pdf");
  });

  it("refuses anything that is not a document and short text", () => {
    expect(parseEmailDraft(null)).toBeNull();
    expect(parseEmailDraft({ ...draft, data: "%PDF" })).toBeNull();
    expect(parseEmailDraft({ ...draft, subject: 42 })).toBeNull();
    expect(parseEmailDraft({ ...draft, body: "x".repeat(10_001) })).toBeNull();
  });

  it("may carry no document at all: a draft of text only, such as a payment reminder", () => {
    const reminder = { to: "ar@acme.example", subject: "Payment reminder", body: "Dear Acme," };
    expect(parseEmailDraft(reminder)).toEqual(reminder);
    expect(parseEmailDraft({ ...reminder, fileName: "reminder.pdf" })).toEqual(reminder);
  });

  it("leaves out an address that could smuggle extra mailto fields", () => {
    expect(parseEmailDraft({ ...draft, to: "a@b.test?bcc=c@d.test" })?.to).toBe("");
    expect(parseEmailDraft({ ...draft, to: "not an address" })?.to).toBe("");
  });

  it("opens a mailto draft with the subject and body encoded, line breaks as CRLF", () => {
    expect(mailtoUrl({ to: "maria@example.test", subject: "A & B", body: "Line 1\nLine 2" })).toBe(
      "mailto:maria@example.test?subject=A%20%26%20B&body=Line%201%0D%0ALine%202",
    );
    expect(mailtoUrl({ to: "", subject: "S", body: "B" })).toBe("mailto:?subject=S&body=B");
  });
});
