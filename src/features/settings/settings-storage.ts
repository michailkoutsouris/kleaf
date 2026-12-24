// Every write to the business file's settings, one function per section. Read
// them with useSettings() (src/context/BusinessContext.tsx). Each write changes
// only its own section on the service, and names the settings version this
// window shows. Sections are independent: a save over a change made elsewhere
// to the SAME section is refused as a conflict (the conflict dialog offers to
// reapply it) instead of saved on settings the owner never saw; a change to
// another section does not stand in its way.
import { queryClient, rpcQueryKey } from "@/lib/query-client";
import { rpcMutation, rpcQuery } from "@/lib/rpc-client";
import { api, type RpcArgs, type RpcName } from "@/lib/rpc-api";
import type { DocumentSeries, DocumentValidity } from "@/shared/business-documents";
import type { TaxCode, TaxGroup } from "@/shared/tax-engine";

/** The settings version the window shows: the cached read useSettings() draws from. */
const shownSettingsVersion = async () =>
  (
    await queryClient.ensureQueryData({
      queryKey: rpcQueryKey(api.settings.getSettings, {}),
      queryFn: () => rpcQuery(api.settings.getSettings, {}),
    })
  ).version;

/**
 * One settings section write, at the settings version the window shows, or at
 * `version` when the caller chains writes: the cache only catches up after the
 * refresh, so a second write in a row passes the version the first returned.
 */
const saveSettingsChange = async <N extends RpcName>(rpc: N, args: RpcArgs<N>, version?: number) =>
  rpcMutation(rpc, { expectedVersion: version ?? (await shownSettingsVersion()), ...args });

/** The base register amount and the business currency, at the settings version the form was loaded at. */
export const saveSettings = ({ baseRegisterAmount, currency, version }: { baseRegisterAmount: number; currency: string; version: number }) =>
  rpcMutation(api.settings.updateSettings, { baseRegisterAmount, currency, expectedVersion: version });

/** The issuer details printed on business documents; every field is optional. */
export type BusinessProfile = {
  companyName: string;
  taxId: string;
  taxOffice: string;
  registryNumber: string;
  registryOffice: string;
  businessProfession: string;
  address: string;
  city: string;
  postalCode: string;
  region: string;
};

/** Saves the business profile. `version` is the one it was loaded at (0 = none saved yet). */
export const saveBusinessProfile = (profile: Partial<BusinessProfile>, version: number) =>
  rpcMutation(api.businessProfile.saveBusinessProfile, {
    ...profile,
    ...(version > 0 ? { expectedVersion: version } : {}),
  });

/** The bank account a payable document prints (IBAN, beneficiary, BIC); an empty IBAN clears them. */
export const savePaymentSettings = (payment: { iban: string; beneficiary: string; bic?: string }, version?: number) =>
  saveSettingsChange(api.settings.updatePaymentSettings, payment, version);

/** The business time zone (an IANA zone): what today, this month and a business date are for this business file. */
export const saveBusinessTimeZone = (timeZone: string, version?: number) =>
  saveSettingsChange(api.settings.updateTimeZone, { timeZone }, version);
export const saveDocumentFormat = (documentFormat: string, version?: number) =>
  saveSettingsChange(api.settings.updateDocumentFormat, { documentFormat }, version);

/** Purchase orders at or over the threshold need approving; null turns approvals off. */
export const saveProcurementSettings = (settings: { poApprovalThreshold: number | null }, version?: number) =>
  saveSettingsChange(api.settings.updateProcurementSettings, settings, version);

/** Whether what the business pays includes tax as it is typed: item costs, suppliers' prices, order lines. */
export const saveCostsIncludeTax = (costsIncludeTax: boolean, version?: number) =>
  saveSettingsChange(api.settings.updateProcurementSettings, { costsIncludeTax }, version);

/** The internal schedule's rules: only the fields given change. */
export const saveScheduleSettings = (changes: RpcArgs<"settings.updateScheduleSettings">, version?: number) =>
  saveSettingsChange(api.settings.updateScheduleSettings, changes, version);

/** One document kind's prefix and yearly restart. */
export const saveDocumentSeries = (series: DocumentSeries, version?: number) =>
  saveSettingsChange(api.settings.saveDocumentSeries, series, version);

/** Turns a notice the owner can turn off (Other's neutral one) on or off for documents issued from now on. */
export const switchDocumentNotice = (
  validity: DocumentValidity & { notice: NonNullable<DocumentValidity["notice"]> },
  on: boolean,
  version?: number,
) => saveSettingsChange(api.settings.updateCountrySettings, { documentValidity: { ...validity, notice: { ...validity.notice, on } } }, version);

/** Adds or replaces one tax code by its id (a new one has none: the service names it); saved sales keep their snapshot. */
export const saveTaxCode = (code: Omit<TaxCode, "id"> & { id?: string }, version?: number) =>
  saveSettingsChange(api.settings.saveTaxCode, code, version);

/** Adds or replaces one tax group by its id (a new one has none: the service names it), and makes it the default with `isDefault`. */
export const saveTaxGroup = (group: Omit<TaxGroup, "id"> & { id?: string }, { isDefault = false } = {}, version?: number) =>
  saveSettingsChange(api.settings.saveTaxGroup, { ...group, isDefault }, version);

/** Whether base catalog prices include tax; it decides the prices resolved from the catalog. */
export const savePricesIncludeTax = (pricesIncludeTax: boolean, version?: number) =>
  saveSettingsChange(api.settings.updateCountrySettings, { pricesIncludeTax }, version);

/** Whether a new repair order opens its check-in entry on its own (a setting the country preset seeded). */
export const setCheckInAutoEntries = (autoEntries: boolean, version?: number) =>
  saveSettingsChange(api.settings.updateCountrySettings, { vehicleCheckInLog: { autoEntries } }, version);
