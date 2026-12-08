import { Dialog } from "@/components/ui/dialog";
import {
  FormDialogShell,
  FormDialogFooter,
} from "@/components/ui/form-dialog-shell";
import { Button } from "@/components/ui/button";
import { ReconciliationTriple } from "@/components/ui/reconciliation-row";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { parseISO } from "date-fns";
import { WarningIcon, PencilIcon, XIcon } from "@/components/ui/phosphor-icons";
import type { RegisterClosureRecord } from "./RegisterClosureDialog";

interface RegisterClosureWarningDialogProps {
  open: boolean;
  onClose: () => void;
  closure: RegisterClosureRecord | null;
  /** Offers Edit closure as the way on from the warnings. */
  onEdit?: (closure: RegisterClosureRecord) => void;
}

const formatDateDisplay = (dateString: string) => {
  try {
    return formatDate(parseISO(dateString), { dateStyle: "long" });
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
  // One warning: what is off and the three figures, divided from the next by a hairline.
  <div className="space-y-3 border-t border-border py-4 first:border-t-0 first:pt-1">
    <div className="flex items-start gap-2">
      <WarningIcon aria-hidden className="mt-0.5 h-4 w-4 flex-shrink-0 text-[hsl(var(--warning-foreground))]" />
      <div className="space-y-1">
        <h3 className="text-control font-medium leading-5 text-foreground">{title}</h3>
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
  onEdit,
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
        allowDismiss
      >
        <div>
          {warnings.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">
              {t("No warnings")}
            </p>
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
            <div className="space-y-1 border-t border-border py-4">
              <h3 className="text-control font-medium leading-5 text-foreground">{t("Notes")}</h3>
              <p className="whitespace-pre-wrap text-sm text-muted-foreground">{closure.notes}</p>
            </div>
          ) : null}
        </div>

        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            <XIcon />
            {t("Close")}
          </Button>
          {onEdit ? (
            <Button
              type="button"
              onClick={() => {
                onClose();
                onEdit(closure);
              }}
            >
              <PencilIcon />
              {t("Edit Closure")}
            </Button>
          ) : null}
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
};

export default RegisterClosureWarningDialog;
