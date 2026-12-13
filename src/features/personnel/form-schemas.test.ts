import { describe, expect, it } from "vitest";

import { personnelSchema } from "./form-schemas";

describe("personnelSchema", () => {
  const staffMember = { firstName: "Nikos", lastName: "Mastoras", employmentType: "full_time", employmentStatus: "active" };

  it("accepts a staff member without a job title", () => {
    const result = personnelSchema.safeParse(staffMember);

    expect(result.success).toBe(true);
    expect(result.success ? result.data.officialTitleCode : "refused").toBeUndefined();
  });

  it("keeps a job title as its ESCO code", () => {
    expect(personnelSchema.parse({ ...staffMember, officialTitleCode: "7231.10" })).toMatchObject({ officialTitleCode: "7231.10" });
  });
});
