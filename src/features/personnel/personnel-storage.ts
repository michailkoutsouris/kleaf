import { rpcMutation } from "@/lib/rpc-client";
import type { EnumValue } from "@/shared/vocabulary";
import type { PERSONNEL_EMPLOYMENT_TYPES, PERSONNEL_PAY_TYPES, PERSONNEL_STATUSES } from "@/shared/vocabularies";
import { publicIdWith } from "@/shared/public-ids";
import { api, type RpcResult } from "@/lib/rpc-api";
import { DEFAULT_PERSONNEL_STATUS } from "@/shared/vocabularies";

export type PersonnelEmploymentType = EnumValue<typeof PERSONNEL_EMPLOYMENT_TYPES>;

export type PersonnelStatus = EnumValue<typeof PERSONNEL_STATUSES>;
export type PersonnelPayType = EnumValue<typeof PERSONNEL_PAY_TYPES>;

type PersonnelAppointmentTopicOverride = {
  durationMinutes?: number | null;
  price?: number | null;
};

export type PersonnelAppointmentTopicOverrides = Record<
  string,
  PersonnelAppointmentTopicOverride
>;

export type Personnel = RpcResult<"personnel.listPersonnel">[number];

/** The save's arguments from a whole staff member: empty fields go as left out, which the service stores as cleared. */
function personnelArgs(id: string, person: Partial<Personnel>) {
  return {
    id,
    firstName: person.firstName ?? "",
    lastName: person.lastName ?? "",
    preferredName: person.preferredName || undefined,
    officialTitleUri: person.officialTitleUri || undefined,
    officialTitleCode: person.officialTitleCode || undefined,
    officialTitleLabelEn: person.officialTitleLabelEn || undefined,
    officialTitleLabelEl: person.officialTitleLabelEl || undefined,
    iscoCode: person.iscoCode || undefined,
    iscoGroup: person.iscoGroup || undefined,
    department: person.department || undefined,
    employmentType: person.employmentType ?? "full_time",
    employmentStatus: person.employmentStatus ?? DEFAULT_PERSONNEL_STATUS,
    startDate: person.startDate || undefined,
    endDate: person.endDate || undefined,
    weeklyHours: person.weeklyHours ?? undefined,
    workingHours: person.workingHours,
    bookableServiceIds: person.bookableServiceIds ?? [],
    bookableServiceOverrides: person.bookableServiceOverrides ?? {},
    calendarColor: person.calendarColor || undefined,
    payType: person.payType || undefined,
    salaryAmount: person.salaryAmount ?? undefined,
    hourlyRate: person.hourlyRate ?? undefined,
    email: person.email || undefined,
    phone: person.phone || undefined,
    taxId: person.taxId || undefined,
    socialInsuranceNumber: person.socialInsuranceNumber || undefined,
    emergencyContactName: person.emergencyContactName || undefined,
    emergencyContactPhone: person.emergencyContactPhone || undefined,
    notes: person.notes || undefined,
    locationId: person.locationId ?? undefined,
  };
}

export const savePersonnel = async (payload: Partial<Personnel>): Promise<Personnel> =>
  rpcMutation(api.personnel.upsertPersonnel, personnelArgs(payload.id ?? publicIdWith("PER"), payload));

/**
 * Saves an edit of `existing` (the row the window holds). A field the patch
 * names wins even when it is empty, so a cleared field is saved cleared; one
 * it leaves out keeps the row's value.
 */
export const updatePersonnel = async (existing: Personnel, payload: Partial<Personnel>): Promise<Personnel> =>
  rpcMutation(api.personnel.upsertPersonnel, {
    ...personnelArgs(existing.id, { ...existing, ...payload }),
    // The version the edit started from: a newer save from another window refuses this one.
    expectedVersion: existing.version,
  });

export const deletePersonnel = async (id: string, options: { cascade?: boolean } = {}): Promise<void> => {
  await rpcMutation(api.personnel.deletePersonnel, { id, ...options });
};
