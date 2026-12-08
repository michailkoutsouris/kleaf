import {
  FormDialogShell,
  FormDialogFooter,
} from "@/components/ui/form-dialog-shell";
import { Button } from "@/components/ui/button";
import { FieldSection } from "@/components/ui/field";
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
  <FieldSection
    stacked
    title={
      <span className="inline-flex items-center gap-2">
        <WarningIcon aria-hidden className="text-warning-foreground" />
        {title}
      </span>
    }
    description={description}
  >
    <ReconciliationTriple
      declared={declared}
      expected={expected}
      variance={variance}
      currencyCode={currencyCode}
    />
  </FieldSection>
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
    <FormDialogShell showsMoney
      open={open}
      onClose={onClose}
      title={t("Reconciliation Warnings")}
      description={formatDateDisplay(closure.date)}
      size="md"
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
          <FieldSection stacked title={t("Notes")}>
            <p className="whitespace-pre-wrap text-sm text-muted-foreground">{closure.notes}</p>
          </FieldSection>
        ) : null}
      </div>

      <FormDialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          <XIcon />
          {t("Close")}
        </Button>
        {onEdit ? (
          <Button
            type="submit"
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
  );
};

export default RegisterClosureWarningDialog;
