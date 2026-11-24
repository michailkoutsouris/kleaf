import { formatCountryDisplayName } from "@/shared/country";
import { getLanguage, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

interface CustomerCountryFigureProps {
  fullAddress?: string | null;
  country?: string | null;
  className?: string;
}

/** The address and the country as text. Nothing is looked up online, so there is no map. */
export function CustomerCountryFigure({
  fullAddress,
  country,
  className,
}: CustomerCountryFigureProps) {
  const countryLabel = formatCountryDisplayName(country, getLanguage() === "el" ? "el" : "en");

  // The country is its own line, so drop it from the end of the address.
  let address = fullAddress?.trim() ?? "";
  for (const candidate of new Set([country, countryLabel])) {
    if (!candidate) continue;
    const escaped = candidate.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    address = address.replace(new RegExp(`,?\\s*${escaped}\\s*$`, "i"), "") || address;
  }

  return (
    <div
      className={cn(
        "flex flex-col justify-center gap-1 rounded-lg border border-border bg-card p-4",
        className,
      )}
    >
      <p className="text-sm font-semibold text-foreground">{countryLabel || t("Not recorded")}</p>
      <p className="text-sm text-muted-foreground">{address || t("Not recorded")}</p>
    </div>
  );
}
