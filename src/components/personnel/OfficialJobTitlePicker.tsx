import * as React from "react";

import { EntityPicker, type EntityPickerOption } from "@/components/ui/entity-picker";
import type { PickerFieldProps } from "@/components/ui/field";
import {
  OFFICIAL_JOB_TITLES,
  type OfficialJobTitle,
} from "@/lib/official-job-titles";
import { officialTitleCodes, officialTitleLabel } from "@/components/personnel/personnel-ui";
import { t, useLanguage, type Language } from "@/lib/i18n";

interface OfficialJobTitlePickerProps extends PickerFieldProps {
  value?: string;
  onChange: (title: OfficialJobTitle | null) => void;
  disabled?: boolean;
}

const buildJobTitleOptions = (language: Language) => {
  return OFFICIAL_JOB_TITLES.map<EntityPickerOption>((title) => {
    const label = officialTitleLabel({ en: title.labelEn, el: title.labelEl }, language);
    const alternateLabel = label === title.labelEl ? title.labelEn : title.labelEl;
    return {
      value: title.uri,
      label,
      description: [officialTitleCodes(title), title.iscoGroup].filter(Boolean).join(" · "),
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
  ...field
}: OfficialJobTitlePickerProps) {
  const language = useLanguage();
  const options = React.useMemo(() => buildJobTitleOptions(language), [language]);

  return (
    <EntityPicker
      {...field}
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
      clearable
      noneLabel={t("Clear title")}
      disabled={disabled}
    />
  );
}
