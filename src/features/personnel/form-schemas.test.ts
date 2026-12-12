import { describe, expect, it } from "vitest";

import { personnelSchema } from "./form-schemas";

describe("personnelSchema", () => {
  const staffMember = { firstName: "Nikos", lastName: "Mastoras", employmentType: "full_time", employmentStatus: "active" };

  it("accepts a staff member without a job title", () => {
    const result = personnelSchema.safeParse(staffMember);

    expect(result.success).toBe(true);
    expect(result.success ? result.data.officialTitleUri : "refused").toBeUndefined();
  });

  it("keeps a job title picked from ESCO, and refuses one from elsewhere", () => {
    const title = {
      officialTitleUri: "http://data.europa.eu/esco/occupation/f2b15a0e-e65a-438a-affb-29b9d50b77d1",
      officialTitleCode: "7231.1",
      officialTitleLabelEn: "automotive mechanic",
      officialTitleLabelEl: "μηχανικός αυτοκινήτων",
      iscoCode: "7231",
    };

    expect(personnelSchema.parse({ ...staffMember, ...title })).toMatchObject(title);
    expect(personnelSchema.safeParse({ ...staffMember, ...title, officialTitleUri: "http://example.com/job" }).success).toBe(false);
  });
});
