import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useTaxSettings } from "@/hooks/use-tax-settings";

interface TaxGroupSelectProps {
  id: string;
  /** A tax group id, or "" for the inherited one (shown as `inheritLabel`). */
  value: string;
  onChange: (value: string) => void;
  /** Offers "" first, under this label: the group that applies when the record names none. */
  inheritLabel?: string;
  disabled?: boolean;
}

/** Picks one of the business file's tax groups (Settings > Tax groups). */
export function TaxGroupSelect({ id, value, onChange, inheritLabel, disabled }: TaxGroupSelectProps) {
  const { settings, wording } = useTaxSettings();
  return (
    <Select none={inheritLabel} value={value} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger id={id}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {(settings.taxGroups ?? []).map((group) => (
          <SelectItem key={group.id} value={group.id}>
            {wording(group.label) || group.id}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
