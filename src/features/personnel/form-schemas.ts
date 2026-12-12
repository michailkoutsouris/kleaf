// This feature's form schemas: each picks its fields from the RPC it saves
// through (the helpers that read what was typed are in src/lib/validation.ts).
import { argsOf, withEmailShape } from "@/lib/validation";
import { inOrder } from "@/shared/rpc-schemas/common";

const personnelArgs = argsOf("personnel.upsertPersonnel");
export const personnelSchema = personnelArgs
  .pick({
    firstName: true,
    lastName: true,
    preferredName: true,
    officialTitleUri: true,
    officialTitleCode: true,
    officialTitleLabelEn: true,
    officialTitleLabelEl: true,
    iscoCode: true,
    iscoGroup: true,
    department: true,
    employmentType: true,
    employmentStatus: true,
    startDate: true,
    endDate: true,
    payType: true,
    salaryAmount: true,
    hourlyRate: true,
    phone: true,
    taxId: true,
    socialInsuranceNumber: true,
    emergencyContactName: true,
    emergencyContactPhone: true,
    notes: true,
  })
  .extend({ email: withEmailShape(personnelArgs.shape.email) })
  .refine(...inOrder("startDate", "endDate", "End date must be after start date"));
