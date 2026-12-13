// The optional official job titles: ESCO occupations, a dataset in data/
// (source and licence in data/README.md). A staff member stores only the
// title's ESCO code; its URI, labels and ISCO group are read from here, so a
// label is never stored in one language.
import file from "../../data/official-job-titles.json";

export type OfficialJobTitle = {
  id: string;
  uri: string;
  code: string;
  iscoCode: string;
  labelEn: string;
  labelEl: string;
  iscoGroup: string;
};

export const OFFICIAL_JOB_TITLE_SOURCE = file.source;

export const OFFICIAL_JOB_TITLES: readonly OfficialJobTitle[] = file.titles;

const BY_CODE = new Map(OFFICIAL_JOB_TITLES.map((title) => [title.code, title]));

/** The title with this ESCO code, or null for none or an unknown code. */
export const findOfficialJobTitle = (code: string | undefined | null): OfficialJobTitle | null => (code ? BY_CODE.get(code) ?? null : null);

/** The ten ISCO-08 major groups, by the first digit of an ISCO code. */
export const ISCO_MAJOR_GROUPS = [
  { value: "0", label: "Armed forces occupations" },
  { value: "1", label: "Managers" },
  { value: "2", label: "Professionals" },
  { value: "3", label: "Technicians and associate professionals" },
  { value: "4", label: "Clerical support workers" },
  { value: "5", label: "Service and sales workers" },
  { value: "6", label: "Skilled agricultural, forestry and fishery workers" },
  { value: "7", label: "Craft and related trades workers" },
  { value: "8", label: "Plant and machine operators and assemblers" },
  { value: "9", label: "Elementary occupations" },
] as const;
