import { afterEach, describe, expect, it } from "vitest";

import { appointmentConfirmation } from "./appointment-confirmation";
import { setFormatOverride } from "@/lib/formats";

afterEach(() => setFormatOverride(null));

const appointment = {
  publicId: "APT-1",
  scheduledStart: "2030-07-22T10:00",
  customerName: "Maria Papadopoulou",
  customerEmail: "maria@example.test",
};

describe("an appointment confirmation", () => {
  it("names the customer, the topic, the day, the time, the staff member and the place, in the computer's formats", () => {
    setFormatOverride("en-GB");
    const confirmation = appointmentConfirmation({
      appointment,
      topic: "Consultation",
      staff: "Alex",
      location: "Studio",
      business: "Kleaf Studio",
    });

    expect(confirmation).toMatchObject({
      title: "Appointment confirmation",
      heading: "Kleaf Studio",
      greeting: "Hello Maria Papadopoulou,",
      paragraphs: ["Your appointment is confirmed."],
      details: [
        ["Appointment topic", "Consultation"],
        ["Date", "Monday, 22 July 2030"],
        ["Time", "10:00"],
        ["Staff member", "Alex"],
        ["Location", "Studio"],
      ],
      fileName: "Appointment confirmation APT-1.pdf",
      to: "maria@example.test",
      subject: "Appointment confirmation · Monday, 22 July 2030",
    });
    expect(confirmation.body).toBe(
      [
        "Hello Maria Papadopoulou,",
        "",
        "Your appointment is confirmed.",
        "",
        "Appointment topic: Consultation",
        "Date: Monday, 22 July 2030",
        "Time: 10:00",
        "Staff member: Alex",
        "Location: Studio",
        "",
        "Kleaf Studio",
      ].join("\n"),
    );
  });

  it("leaves out what the appointment doesn't have", () => {
    setFormatOverride("en-GB");
    const confirmation = appointmentConfirmation({
      appointment: { ...appointment, customerName: null, customerEmail: null },
    });
    expect(confirmation.greeting).toBeUndefined();
    expect(confirmation.details.map(([label]) => label)).toEqual(["Date", "Time"]);
    expect(confirmation.to).toBe("");
    expect(confirmation.body).toBe("Your appointment is confirmed.\n\nDate: Monday, 22 July 2030\nTime: 10:00");
  });

  it("greets a business's contact person, not the company the appointment is listed under", () => {
    const confirmation = appointmentConfirmation({
      appointment: { ...appointment, customerName: "Acme SA" },
      addressee: "Alice Doe",
    });
    expect(confirmation.greeting).toBe("Hello Alice Doe,");
  });

  it("words the letter in the language it is given, as the other customer letters are", () => {
    setFormatOverride("en-GB");
    const confirmation = appointmentConfirmation({ appointment, staff: "Alex", language: "el" });
    expect(confirmation).toMatchObject({
      title: "Επιβεβαίωση ραντεβού",
      greeting: "Αγαπητέ/ή Maria Papadopoulou,",
      paragraphs: ["Το ραντεβού σας επιβεβαιώθηκε."],
      details: [
        ["Ημερομηνία", "Monday, 22 July 2030"],
        ["Ώρα", "10:00"],
        ["Εργαζόμενος", "Alex"],
      ],
    });
  });
});
