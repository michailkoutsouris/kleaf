import { Dialog } from "@/components/ui/dialog";
import {
  FormDialogShell,
  FormDialogFooter,
} from "@/components/ui/form-dialog-shell";
import { Button } from "@/components/ui/button";
import { ReconciliationTriple } from "@/components/ui/reconciliation-row";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { t, getLanguage } from "@/lib/i18n";
import { format, parseISO } from "date-fns";
import { el } from "date-fns/locale";
import { AlertTriangle, X } from "@/components/ui/phosphor-icons";
import type { RegisterClosureRecord } from "./RegisterClosureDialog";

interface RegisterClosureWarningDialogProps {
  open: boolean;
  onClose: () => void;
  closure: RegisterClosureRecord | null;
}

const formatDateDisplay = (dateString: string) => {
  try {
    const parsed = parseISO(dateString);
    const locale = getLanguage() === "el" ? el : undefined;
    return format(parsed, "dd MMMM yyyy", { locale });
  } catch {
    return dateString;
  }
};

const WarningBlock = ({
  title,
  description,
  declared,
  expected,
  variance,
  currencyCode,
}: {
  title: string;
  description: string;
  declared: number;
  expected: number;
  variance: number;
  currencyCode?: string | null;
}) => (
  <div className="space-y-3 rounded-md border border-warning/30 bg-warning/5 p-4">
    <div className="flex items-start gap-2">
      <AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0 text-warning" />
      <div className="space-y-1">
        <p className="text-sm font-medium text-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
    </div>
    <ReconciliationTriple
      declared={declared}
      expected={expected}
      variance={variance}
      currencyCode={currencyCode}
    />
  </div>
);

const RegisterClosureWarningDialog = ({
  open,
  onClose,
  closure,
}: RegisterClosureWarningDialogProps) => {
  const { currencyCode } = useOrganizationCurrency();

  if (!closure) return null;

  const warnings = closure.warnings;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <FormDialogShell
        title={t("Reconciliation Warnings")}
        description={formatDateDisplay(closure.date)}
        contentClassName="sm:max-w-md"
      >
        <div className="space-y-4 py-1">
          {warnings.length === 0 ? (
            <div className="py-4 text-center text-sm text-muted-foreground">
              {t("No warnings")}
            </div>
          ) : (
            warnings.map((warning) => {
              if (warning.type === "sales_total_mismatch") {
                return (
                  <WarningBlock
                    key="sales_total"
                    title={t("Sales Total Mismatch")}
                    description={t(
                      "The declared total sales do not match the recorded customer sales for this date.",
                    )}
                    declared={warning.declared}
                    expected={warning.expected}
                    variance={warning.variance}
                    currencyCode={currencyCode}
                  />
                );
              }

              if (warning.type === "card_sales_mismatch") {
                return (
                  <WarningBlock
                    key="card_sales"
                    title={t("Card/Bank Sales Mismatch")}
                    description={t(
                      "The declared card/bank sales do not match the recorded card/bank customer sales for this date.",
                    )}
                    declared={warning.declared}
                    expected={warning.expected}
                    variance={warning.variance}
                    currencyCode={currencyCode}
                  />
                );
              }

              return (
                <WarningBlock
                  key="cash_total"
                  title={t("Cash Total Mismatch")}
                  description={t(
                    "The closing cash does not match the expected amount (opening cash + cash sales).",
                  )}
                  declared={warning.declared}
                  expected={warning.expected}
                  variance={warning.variance}
                  currencyCode={currencyCode}
                />
              );
            })
          )}

          {closure.notes ? (
            <div className="rounded-md border border-border bg-muted/30 p-4">
              <p className="mb-1 text-xs font-medium text-muted-foreground">
                {t("Notes")}
              </p>
              <p className="text-sm text-foreground">{closure.notes}</p>
            </div>
          ) : null}
        </div>

        <FormDialogFooter>
          <Button className="w-full" variant="outline" onClick={onClose}>
            <X className="h-4 w-4" />
            {t("Close")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
};

export default RegisterClosureWarningDialog;
