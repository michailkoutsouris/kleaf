import * as React from "react";

import { EntityPicker, type EntityPickerOption } from "@/components/vehicles/EntityPicker";
import {
  OFFICIAL_JOB_TITLES,
  type OfficialJobTitle,
} from "@/lib/official-job-titles";
import { getLanguage, t } from "@/lib/i18n";

interface OfficialJobTitlePickerProps {
  value?: string;
  onChange: (title: OfficialJobTitle | null) => void;
  disabled?: boolean;
}

const buildJobTitleOptions = (language: ReturnType<typeof getLanguage>) => {
  return OFFICIAL_JOB_TITLES.map<EntityPickerOption>((title) => {
    const label = language === "el" ? title.labelEl : title.labelEn;
    const alternateLabel = language === "el" ? title.labelEn : title.labelEl;
    return {
      value: title.uri,
      label,
      description: `${title.code} · ISCO-08 ${title.iscoCode}${title.iscoGroup ? ` · ${title.iscoGroup}` : ""}`,
      keywords: [
        title.code,
        title.iscoCode,
        title.labelEn,
        title.labelEl,
        alternateLabel,
        title.iscoGroup,
      ].filter((keyword): keyword is string => Boolean(keyword)),
    };
  });
};

export function OfficialJobTitlePicker({
  value,
  onChange,
  disabled,
}: OfficialJobTitlePickerProps) {
  const language = getLanguage();
  const options = React.useMemo(() => buildJobTitleOptions(language), [language]);

  return (
    <EntityPicker
      options={options}
      value={value}
      onChange={(nextValue) => {
        const selected = nextValue
          ? OFFICIAL_JOB_TITLES.find((title) => title.uri === nextValue) ?? null
          : null;
        onChange(selected);
      }}
      placeholder={t("Select official ESCO title")}
      searchPlaceholder={t("Search ESCO title, code, or ISCO group")}
      emptyLabel={t("No official title found")}
      clearLabel={t("Clear title")}
      allowClear
      disabled={disabled}
    />
  );
}
