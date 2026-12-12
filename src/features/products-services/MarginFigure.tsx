import { Badge } from "@/components/ui/badge";
import { Figure } from "@/components/ui/figure";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { isLowMargin, profitMargin } from "@/shared/margin";

/**
 * A price's profit margin, (price − cost) / price, as a percent in the format
 * locale: in the danger colour below zero, with the Low margin badge under
 * 20%. With no price or no cost there is no margin to show, so it reads "—".
 */
export function MarginFigure({ price, cost }: { price: number; cost: number }) {
  const margin = profitMargin(price, cost);
  if (margin === null) return <Figure>—</Figure>;
  return (
    <>
      {isLowMargin(margin) && <Badge tone="warning">{t("Low margin")}</Badge>}
      <Figure negative={margin < 0}>
        {formatNumber(margin / 100, { style: "percent", minimumFractionDigits: 1, maximumFractionDigits: 1 })}
      </Figure>
    </>
  );
}
