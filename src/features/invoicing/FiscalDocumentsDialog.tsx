import { useState, type FormEvent, useId } from "react";

import { EmptyLine } from "@/components/ui/state";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { DataTableRowActions } from "@/components/ui/data-table-actions";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { DataTableCodeText } from "@/components/ui/data-table-content";
import { Field, FieldError, FieldLabel, FieldRow, FieldSection, useFormFill } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { WarningIcon, PencilIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import {
  deleteFiscalDocument,
  FISCAL_DOCUMENT_CHANNEL,
  saveFiscalDocument,
  type FiscalDocumentRecord,
  type FiscalDocumentTarget,
} from "./fiscal-documents-storage";
import type { FiscalDocumentChannel } from "@/shared/vocabularies";
import { t } from "@/lib/i18n";
import { RECORD_WORDING } from "@/lib/record-wording";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { useSave } from "@/hooks/use-save";
import { useFormErrors } from "@/hooks/use-form-errors";
import { maxLengths } from "@/lib/validation";
import { fiscalDocumentSchema } from "./form-schemas";
import { recordSavedToast } from "@/lib/record-toasts";
import { useRowDelete } from "@/hooks/use-row-delete";

const MAX = maxLengths(fiscalDocumentSchema);

interface FiscalDocumentsDialogProps {
  open: boolean;
  onClose: () => void;
  /** The sale or business document the records cover. */
  target: FiscalDocumentTarget | null;
  /** How the window names that sale or document (its id or document number). */
  subject?: string;
}

const EMPTY = { channel: "authority_app" as FiscalDocumentChannel, documentNumber: "", authorityMark: "" };

/**
 * The tax documents the owner issued outside the app for one sale or business
 * document: listed, recorded, edited and deleted here. Each is labelled as
 * entered by the owner and not verified; nothing is sent anywhere.
 */
export function FiscalDocumentsDialog({ open, onClose, target, subject }: FiscalDocumentsDialogProps) {
  const uid = useId();
  // Shown under a required field once a save is refused for it, and cleared as it is filled.
  const form = useFormErrors<"documentNumber" | "authorityMark">();
  const { errors } = form;
  const [values, setValues] = useState(EMPTY);
  const [editing, setEditing] = useState<FiscalDocumentRecord | null>(null);
  const { saving: busy, save, conflictDialog } = useSave();
  const { data: records } = useRpcQuery(api.fiscalDocuments.listFiscalDocuments, target ?? {}, {
    enabled: open && target != null,
  });
  const recordDelete = useRowDelete(
    records ?? null,
    async (record: FiscalDocumentRecord, options) => {
      await deleteFiscalDocument(record.id, options);
      if (editing?.id === record.id) stopEdit();
    },
    { kind: "fiscal_document", rowId: (record) => record.id, name: (record) => record.documentNumber },
  );

  const targetId = target?.saleId ?? target?.invoiceId;
  useFormFill(open, [targetId], () => {
    setValues(EMPTY);
    setEditing(null);
    form.reset();
  });

  const startEdit = (record: FiscalDocumentRecord) => {
    setEditing(record);
    setValues({ channel: record.channel, documentNumber: record.documentNumber, authorityMark: record.authorityMark });
    form.reset();
  };
  const stopEdit = () => {
    setEditing(null);
    setValues(EMPTY);
    form.reset();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!target || busy) return;
    const parsed = form.check(fiscalDocumentSchema, values);
    if (!parsed) return;
    const fields = { channel: values.channel, documentNumber: parsed.documentNumber!, authorityMark: parsed.authorityMark! };
    await save(
      async (atVersion) => {
        await saveFiscalDocument(
          editing ? { id: editing.id, expectedVersion: atVersion ?? editing.version, ...fields } : { ...fields, ...target },
        );
        recordSavedToast("fiscal_document", {
          isNew: !editing,
          name: fields.documentNumber,
          link: target?.invoiceId ? { to: "invoice", id: target.invoiceId } : { to: "sales" },
        });
      },
      {
        silent: true,
        errorTitle: t("Couldn't save the fiscal document"),
        onSaved: stopEdit,
        onReload: stopEdit,
      },
    );
  };

  const listed = records ?? [];

  return (
    <>
    <FormDialogShell fields={form.fields}
      open={open}
      onClose={onClose}
      onBack={editing ? stopEdit : undefined}
      title={t("Recorded fiscal documents")}
      description={
        <>
          {subject ? <span className="block font-medium text-foreground">{subject}</span> : null}
          {t(
            "Tax documents you issued outside kleaf, through the tax authority's app, a provider or a fiscal device. kleaf does not send or check them.",
          )}
        </>
      }
      size="3xl"
    >
      <div>
        <FieldSection title={t("Recorded")} stacked>
          {records === undefined ? (
            <LinesSkeleton count={2} />
          ) : listed.length === 0 ? (
            <EmptyLine>{t("No fiscal documents recorded yet.")}</EmptyLine>
          ) : (
            <div className="kleaf-inset-list overflow-hidden">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t("Channel")}</TableHead>
                    <TableHead>{t("Document number")}</TableHead>
                    <TableHead>{t("Authority mark")}</TableHead>
                    <TableHead />
                    <TableHead>
                      <span className="sr-only">{t("Actions")}</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {listed.map((record) => (
                    <TableRow key={record.id} data-state={editing?.id === record.id ? "selected" : undefined}>
                      <TableCell>{FISCAL_DOCUMENT_CHANNEL.label(record.channel)}</TableCell>
                      <TableCell>
                        <DataTableCodeText>{record.documentNumber}</DataTableCodeText>
                      </TableCell>
                      <TableCell>
                        <DataTableCodeText>{record.authorityMark}</DataTableCodeText>
                      </TableCell>
                      <TableCell>
                        <Badge tone="warning" icon={WarningIcon}>
                          {t("Entered by you, not verified")}
                        </Badge>
                      </TableCell>
                      <TableCell align="right">
                        <DataTableRowActions>
                          <IconActionButton type="button" aria-label={t(RECORD_WORDING.fiscal_document.edit)} onClick={() => startEdit(record)}>
                            <PencilIcon />
                          </IconActionButton>
                          <IconActionButton
                            type="button"
                            tone="danger"
                            aria-label={t(RECORD_WORDING.fiscal_document.delete)}
                            onClick={() => recordDelete.ask(record)}
                          >
                            <TrashIcon />
                          </IconActionButton>
                        </DataTableRowActions>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </FieldSection>

        <FieldSection title={editing ? t(RECORD_WORDING.fiscal_document.edit) : t(RECORD_WORDING.fiscal_document.add)} stacked>
          <FieldRow columns={3}>
            <Field>
              <FieldLabel htmlFor={`${uid}-fiscal-channel`}>{t("Channel")}</FieldLabel>
              <Select value={values.channel} onValueChange={(value) => setValues((f) => ({ ...f, channel: value as FiscalDocumentChannel }))}>
                <SelectTrigger id={`${uid}-fiscal-channel`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FISCAL_DOCUMENT_CHANNEL.options().map(({ value, label }) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field name="documentNumber">
              <FieldLabel htmlFor={`${uid}-fiscal-number`} required>
                {t("Document number")}
              </FieldLabel>
              <Input
                id={`${uid}-fiscal-number`}
                value={values.documentNumber}
                onChange={(e) => {
                  setValues((f) => ({ ...f, documentNumber: e.target.value }));
                  form.clear("documentNumber");
                }}
                maxLength={MAX.documentNumber}
                aria-required="true"
                aria-invalid={errors.documentNumber ? true : undefined}
                aria-describedby={errors.documentNumber ? `${uid}-fiscal-number-error` : undefined}
              />
              {errors.documentNumber && <FieldError id={`${uid}-fiscal-number-error`}>{errors.documentNumber}</FieldError>}
            </Field>
            <Field name="authorityMark">
              <FieldLabel htmlFor={`${uid}-fiscal-mark`} required>
                {t("Authority mark")}
              </FieldLabel>
              <Input
                id={`${uid}-fiscal-mark`}
                value={values.authorityMark}
                onChange={(e) => {
                  setValues((f) => ({ ...f, authorityMark: e.target.value }));
                  form.clear("authorityMark");
                }}
                maxLength={MAX.authorityMark}
                aria-required="true"
                aria-invalid={errors.authorityMark ? true : undefined}
                aria-describedby={errors.authorityMark ? `${uid}-fiscal-mark-error` : undefined}
              />
              {errors.authorityMark && <FieldError id={`${uid}-fiscal-mark-error`}>{errors.authorityMark}</FieldError>}
            </Field>
          </FieldRow>
        </FieldSection>

        <FormDialogFooter cancel={editing ? "Cancel" : "Close"} onCancel={editing ? stopEdit : onClose} busy={busy}>
          <SaveButton isNew={!editing} onClick={submit} loading={busy}>
            {editing ? t("Save changes") : t("Record fiscal document")}
          </SaveButton>
        </FormDialogFooter>
      </div>
      <DeleteConfirmDialog
        title={t(RECORD_WORDING.fiscal_document.delete)}
        description={t("This removes the record from this business file. The document you issued is not affected.")}
        {...recordDelete.dialogProps}
      />
    </FormDialogShell>
    {conflictDialog}
    </>
  );
}
