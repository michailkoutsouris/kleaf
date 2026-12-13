import { describe, expect, it } from "vitest";

import { DEFAULT_STAFF_COLOR } from "@/shared/calendar";

import { staffDisplay } from "./personnel-ui";

const person = {
  fullName: "Nikos Mastoras",
  preferredName: "",
  calendarColor: null,
  department: null,
  officialTitleLabelEn: "vehicle technician",
  officialTitleLabelEl: "τεχνικός οχημάτων",
  officialTitleCode: "7231.10",
  iscoCode: "7231",
};

describe("staffDisplay", () => {
  it("falls back to the full name, the default colour and the title", () => {
    expect(staffDisplay(person, "en")).toEqual({
      name: "Nikos Mastoras",
      color: DEFAULT_STAFF_COLOR,
      title: "vehicle technician",
      codes: "ESCO 7231.10 · ISCO-08 7231",
      subtitle: "vehicle technician",
    });
  });

  it("reads the Greek title in Greek, the English one in any other language", () => {
    expect(staffDisplay(person, "el").title).toBe("τεχνικός οχημάτων");
    expect(staffDisplay(person, "de").title).toBe("vehicle technician");
    expect(staffDisplay({ ...person, officialTitleLabelEl: null }, "el").title).toBe("vehicle technician");
  });
});
