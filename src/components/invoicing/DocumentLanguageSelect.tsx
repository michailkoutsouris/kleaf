import { Select, SelectContent, SelectOptions, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DOCUMENT_LANGUAGE_OPTIONS } from "@/lib/invoice-format";
import type { DocumentLanguage } from "@/shared/document-wording";

/** The language a document (invoice, quote, reminder) is written in. The caller gives the label. */
export function DocumentLanguageSelect({
  value,
  onChange,
  id,
  disabled,
  "aria-label": ariaLabel,
}: {
  value: DocumentLanguage;
  onChange: (language: DocumentLanguage) => void;
  id?: string;
  disabled?: boolean;
  "aria-label"?: string;
}) {
  return (
    <Select value={value} onValueChange={(next) => onChange(next as DocumentLanguage)} disabled={disabled}>
      <SelectTrigger id={id} aria-label={ariaLabel}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectOptions options={DOCUMENT_LANGUAGE_OPTIONS} />
      </SelectContent>
    </Select>
  );
}
