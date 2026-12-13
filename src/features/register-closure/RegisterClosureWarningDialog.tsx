import {
  FormDialogShell,
  FormDialogFooter,
} from "@/components/ui/form-dialog-shell";
import { Button } from "@/components/ui/button";
import { FieldSection, NotesDisplay } from "@/components/ui/field";
import { ReconciliationTriple } from "@/components/ui/reconciliation-row";
import { TONE_TEXT } from "@/components/ui/tone";
import { useBusinessCurrency } from "@/context/BusinessContext";
import { RECORD_DATE, formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { RECORD_WORDING } from "@/lib/record-wording";
import { WarningIcon, PencilIcon } from "@/components/ui/phosphor-icons";
import type { RegisterClosureRecord } from "./RegisterClosureDialog";

interface RegisterClosureWarningDialogProps {
  open: boolean;
  onClose: () => void;
  closure: RegisterClosureRecord | null;
  /** Offers Edit register closure as the way on from the warnings. */
  onEdit?: (closure: RegisterClosureRecord) => void;
}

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
        <WarningIcon aria-hidden className={TONE_TEXT.warning} />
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
  const { currencyCode } = useBusinessCurrency();

  if (!closure) return null;

  const closureCurrency = closure.currency ?? currencyCode;
  const warnings = closure.warnings;

  return (
    <FormDialogShell showsMoney
      open={open}
      onClose={onClose}
      title={t("Reconciliation warnings")}
      description={formatDate(closure.date, RECORD_DATE)}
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
                  title={t("Sales total mismatch")}
                  description={t(
                    "The declared total sales do not match the recorded customer sales for this date.",
                  )}
                  declared={warning.declared}
                  expected={warning.expected}
                  variance={warning.variance}
                  currencyCode={closureCurrency}
                />
              );
            }

            if (warning.type === "card_sales_mismatch") {
              return (
                <WarningBlock
                  key="card_sales"
                  title={t("Card/bank sales mismatch")}
                  description={t(
                    "The declared card/bank sales do not match the recorded card/bank customer sales for this date.",
                  )}
                  declared={warning.declared}
                  expected={warning.expected}
                  variance={warning.variance}
                  currencyCode={closureCurrency}
                />
              );
            }

            return (
              <WarningBlock
                key="cash_total"
                title={t("Cash total mismatch")}
                description={t(
                  "The closing cash does not match the expected amount (opening cash + cash sales).",
                )}
                declared={warning.declared}
                expected={warning.expected}
                variance={warning.variance}
                currencyCode={closureCurrency}
              />
            );
          })
        )}

        <NotesDisplay notes={closure.notes} />
      </div>

      <FormDialogFooter cancel="Close">
        {onEdit ? (
          <Button
            type="submit"
            onClick={() => {
              onClose();
              onEdit(closure);
            }}
          >
            <PencilIcon />
            {t(RECORD_WORDING.register_closure.edit)}
          </Button>
        ) : null}
      </FormDialogFooter>
    </FormDialogShell>
  );
};

export default RegisterClosureWarningDialog;
