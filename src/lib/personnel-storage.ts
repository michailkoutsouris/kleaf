import { rpcMutation, rpcQuery } from "@/lib/rpc-client";
import type { EnumValue } from "@/shared/vocabulary";
import type { PERSONNEL_EMPLOYMENT_TYPES, PERSONNEL_PAY_TYPES, PERSONNEL_STATUSES } from "@/shared/vocabularies";
import { publicIdWith } from "@/shared/public-ids";
import { api } from "@/lib/rpc-api";

export type PersonnelEmploymentType = EnumValue<typeof PERSONNEL_EMPLOYMENT_TYPES>;

export type PersonnelStatus = EnumValue<typeof PERSONNEL_STATUSES>;
export type PersonnelPayType = EnumValue<typeof PERSONNEL_PAY_TYPES>;

export type PersonnelAppointmentTopicOverride = {
  durationMinutes?: number | null;
  price?: number | null;
};

export type PersonnelAppointmentTopicOverrides = Record<
  string,
  PersonnelAppointmentTopicOverride
>;

export interface Personnel {
  id: string;
  firstName: string;
  lastName: string;
  fullName: string;
  preferredName?: string | null;
  // The official job title (an ESCO occupation) is optional.
  officialTitleUri?: string | null;
  officialTitleCode?: string | null;
  officialTitleLabelEn?: string | null;
  officialTitleLabelEl?: string | null;
  iscoCode?: string | null;
  iscoGroup?: string | null;
  department?: string | null;
  employmentType: PersonnelEmploymentType;
  employmentStatus: PersonnelStatus;
  startDate?: string | null;
  endDate?: string | null;
  weeklyHours?: number | null;
  workingHours?: import("@/lib/appointment-scheduling").StaffWorkingHours;
  bookableServiceIds?: string[];
  bookableServiceOverrides?: PersonnelAppointmentTopicOverrides;
  calendarColor?: string | null;
  payType?: PersonnelPayType | null;
  salaryAmount?: number | null;
  hourlyRate?: number | null;
  email?: string | null;
  phone?: string | null;
  taxId?: string | null;
  socialInsuranceNumber?: string | null;
  emergencyContactName?: string | null;
  emergencyContactPhone?: string | null;
  notes?: string | null;
  locationId?: string | null;
  isActive: boolean;
  createdAt: number;
  updatedAt?: number | null;
  version?: number;
}

export type PersonnelMetrics = {
  totalPersonnel: number;
  activePersonnel: number;
  onLeavePersonnel: number;
  contractorPersonnel: number;
  departments: number;
  contractsEndingSoon: number;
};

const JOB_TITLE_FIELDS = [
  "officialTitleUri",
  "officialTitleCode",
  "officialTitleLabelEn",
  "officialTitleLabelEl",
  "iscoCode",
  "iscoGroup",
] as const;

function buildLocalPersonnel(
  payload: Partial<Personnel>,
  id: string,
  existing?: Personnel | null,
): Personnel {
  const firstName = payload.firstName ?? existing?.firstName ?? "";
  const lastName = payload.lastName ?? existing?.lastName ?? "";
  const now = Date.now();
  // A job-title field set to null clears it; left out, the current one stays.
  const titleField = (key: (typeof JOB_TITLE_FIELDS)[number]) =>
    payload[key] !== undefined ? payload[key] : (existing?.[key] ?? null);
  return {
    id: payload.id ?? id,
    firstName,
    lastName,
    fullName:
      payload.fullName ||
      `${firstName} ${lastName}`.trim() ||
      existing?.fullName ||
      "",
    preferredName: payload.preferredName ?? existing?.preferredName ?? null,
    ...Object.fromEntries(JOB_TITLE_FIELDS.map((key) => [key, titleField(key)])),
    department: payload.department ?? existing?.department ?? null,
    employmentType: payload.employmentType ?? existing?.employmentType ?? "full_time",
    employmentStatus:
      payload.employmentStatus ?? existing?.employmentStatus ?? "active",
    startDate: payload.startDate ?? existing?.startDate ?? null,
    endDate: payload.endDate ?? existing?.endDate ?? null,
    weeklyHours: payload.weeklyHours ?? existing?.weeklyHours ?? null,
    workingHours: payload.workingHours ?? existing?.workingHours,
    bookableServiceIds:
      payload.bookableServiceIds ?? existing?.bookableServiceIds ?? [],
    bookableServiceOverrides:
      payload.bookableServiceOverrides ??
      existing?.bookableServiceOverrides ??
      {},
    calendarColor: payload.calendarColor ?? existing?.calendarColor ?? null,
    payType: payload.payType ?? existing?.payType ?? null,
    salaryAmount: payload.salaryAmount ?? existing?.salaryAmount ?? null,
    hourlyRate: payload.hourlyRate ?? existing?.hourlyRate ?? null,
    email: payload.email ?? existing?.email ?? null,
    phone: payload.phone ?? existing?.phone ?? null,
    taxId: payload.taxId ?? existing?.taxId ?? null,
    socialInsuranceNumber:
      payload.socialInsuranceNumber ?? existing?.socialInsuranceNumber ?? null,
    emergencyContactName:
      payload.emergencyContactName ?? existing?.emergencyContactName ?? null,
    emergencyContactPhone: payload.emergencyContactPhone ?? existing?.emergencyContactPhone ?? null,
    notes: payload.notes ?? existing?.notes ?? null,
    locationId: payload.locationId ?? existing?.locationId ?? null,
    isActive: payload.isActive ?? existing?.isActive ?? true,
    createdAt: existing?.createdAt ?? payload.createdAt ?? now,
    updatedAt: now,
    version: payload.version ?? existing?.version ?? 1,
  };
}

function buildPersonnelMutationArgs(personnel: Personnel) {
  return {
    id: personnel.id,
    firstName: personnel.firstName,
    lastName: personnel.lastName,
    preferredName: personnel.preferredName || undefined,
    officialTitleUri: personnel.officialTitleUri || undefined,
    officialTitleCode: personnel.officialTitleCode || undefined,
    officialTitleLabelEn: personnel.officialTitleLabelEn || undefined,
    officialTitleLabelEl: personnel.officialTitleLabelEl || undefined,
    iscoCode: personnel.iscoCode || undefined,
    iscoGroup: personnel.iscoGroup || undefined,
    department: personnel.department || undefined,
    employmentType: personnel.employmentType,
    employmentStatus: personnel.employmentStatus,
    startDate: personnel.startDate || undefined,
    endDate: personnel.endDate || undefined,
    weeklyHours: personnel.weeklyHours ?? undefined,
    workingHours: personnel.workingHours,
    bookableServiceIds: personnel.bookableServiceIds,
    bookableServiceOverrides: personnel.bookableServiceOverrides,
    calendarColor: personnel.calendarColor || undefined,
    payType: personnel.payType || undefined,
    salaryAmount: personnel.salaryAmount ?? undefined,
    hourlyRate: personnel.hourlyRate ?? undefined,
    email: personnel.email || undefined,
    phone: personnel.phone || undefined,
    taxId: personnel.taxId || undefined,
    socialInsuranceNumber: personnel.socialInsuranceNumber || undefined,
    emergencyContactName: personnel.emergencyContactName || undefined,
    emergencyContactPhone: personnel.emergencyContactPhone || undefined,
    notes: personnel.notes || undefined,
    locationId: personnel.locationId ?? undefined,
  };
}

export const getPersonnel = async (): Promise<Personnel[]> => {
  return rpcQuery<Personnel[]>(api.personnel.listPersonnel, {});
};

export const savePersonnel = async (
  payload: Partial<Personnel>,
): Promise<Personnel> => {
  const personnel = buildLocalPersonnel(
    payload,
    payload.id ?? publicIdWith("PER"),
  );
  const result = await rpcMutation<Personnel>(
    api.personnel.upsertPersonnel,
    {
      ...buildPersonnelMutationArgs(personnel),
    },
  );
  return result;
};

export const updatePersonnel = async (
  id: string,
  payload: Partial<Personnel>,
): Promise<Personnel> => {
  // Merge over the current server row so a partial patch never clears
  // unspecified fields (no single-get RPC exists for personnel).
  const existing = (await getPersonnel()).find((person) => person.id === id);
  const personnel = buildLocalPersonnel({ ...payload, id }, id, existing);
  const result = await rpcMutation<Personnel>(
    api.personnel.upsertPersonnel,
    {
      ...buildPersonnelMutationArgs(personnel),
    },
  );
  return result;
};

export const deletePersonnel = async (id: string): Promise<void> => {
  await rpcMutation(api.personnel.deletePersonnel, {
    id,
  });
};
