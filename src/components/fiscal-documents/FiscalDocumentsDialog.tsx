import { useEffect, useRef, useState, type FormEvent } from "react";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTableActionsGroup, DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { DataTableCodeText } from "@/components/ui/data-table-content";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel, FieldSection } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { AlertTriangle, Pencil, Plus, Save, Trash2, X } from "@/components/ui/phosphor-icons";
import { Skeleton } from "@/components/ui/skeleton";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import {
  deleteFiscalDocument,
  FISCAL_DOCUMENT_CHANNELS,
  saveFiscalDocument,
  type FiscalDocumentChannel,
  type FiscalDocumentRecord,
  type FiscalDocumentTarget,
} from "@/lib/fiscal-documents-storage";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";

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
  const { toast } = useToast();
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<FiscalDocumentRecord | null>(null);
  const [busy, setBusy] = useState(false);
  // Shown under a required field once a save is refused for it, and cleared as it is filled.
  const [errors, setErrors] = useState<{ documentNumber?: string; authorityMark?: string }>({});
  // The record whose deletion is being confirmed, and whether it is under way.
  const [pendingDelete, setPendingDelete] = useState<FiscalDocumentRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const { data: records } = useRpcQuery<FiscalDocumentRecord[]>(api.fiscalDocuments.listFiscalDocuments, target ?? {}, {
    enabled: open && target != null,
  });

  const targetId = target?.saleId ?? target?.invoiceId;
  useEffect(() => {
    if (!open) return;
    setForm(EMPTY);
    setEditing(null);
    setErrors({});
  }, [open, targetId]);

  const startEdit = (record: FiscalDocumentRecord) => {
    setEditing(record);
    setForm({ channel: record.channel, documentNumber: record.documentNumber, authorityMark: record.authorityMark });
    setErrors({});
  };
  const stopEdit = () => {
    setEditing(null);
    setForm(EMPTY);
    setErrors({});
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!target || busy) return;
    const fields = { channel: form.channel, documentNumber: form.documentNumber.trim(), authorityMark: form.authorityMark.trim() };
    const refused = {
      documentNumber: fields.documentNumber ? undefined : t("Document number is required"),
      authorityMark: fields.authorityMark ? undefined : t("Authority mark is required"),
    };
    setErrors(refused);
    if (refused.documentNumber || refused.authorityMark) {
      formRef.current?.querySelector<HTMLElement>(refused.documentNumber ? "#fiscal-number" : "#fiscal-mark")?.focus();
      return;
    }
    setBusy(true);
    try {
      await saveFiscalDocument(editing ? { id: editing.id, expectedVersion: editing.version, ...fields } : { ...fields, ...target });
      toast({ title: editing ? t("Fiscal document updated") : t("Fiscal document recorded"), description: fields.documentNumber, actions: [target?.invoiceId ? toastLinks.invoice(target.invoiceId) : toastLinks.sales()] });
      stopEdit();
    } catch (error) {
      toast({
        title: t("Couldn't save the fiscal document"),
        description: error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const record = pendingDelete;
    if (!record) return;
    setDeleting(true);
    try {
      await deleteFiscalDocument(record.id);
      if (editing?.id === record.id) stopEdit();
      toast({ title: t("Fiscal document deleted"), description: record.documentNumber, actions: [toastLinks.history()] });
    } catch (error) {
      toast({
        title: t("Couldn't delete the fiscal document"),
        description: error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  const listed = records ?? [];

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <FormDialogShell
        title={t("Recorded fiscal documents")}
        description={
          <>
            {subject ? <span className="block font-medium text-foreground">{subject}</span> : null}
            {t(
              "Tax documents you issued outside LM Korvin, through the tax authority's app, a provider or a fiscal device. LM Korvin does not send or check them.",
            )}
          </>
        }
        contentClassName="sm:max-w-3xl"
      >
        <form ref={formRef} onSubmit={submit} noValidate>
          <FieldSection title={t("Recorded")} className="md:grid-cols-1">
            {records === undefined ? (
              <div className="space-y-2" aria-busy="true">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            ) : listed.length === 0 ? (
              <p className="text-[0.8125rem] text-muted-foreground">{t("No fiscal documents recorded yet.")}</p>
            ) : (
              <div className="overflow-hidden rounded-lg border border-border">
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
                        <TableCell>{t(FISCAL_DOCUMENT_CHANNELS[record.channel] ?? record.channel)}</TableCell>
                        <TableCell>
                          <DataTableCodeText>{record.documentNumber}</DataTableCodeText>
                        </TableCell>
                        <TableCell>
                          <DataTableCodeText>{record.authorityMark}</DataTableCodeText>
                        </TableCell>
                        <TableCell>
                          <Badge variant="warning" icon={AlertTriangle}>
                            {t("Entered by you, not verified")}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <DataTableActionsGroup>
                            <DataTableIconActionButton type="button" aria-label={t("Edit fiscal document")} onClick={() => startEdit(record)}>
                              <Pencil />
                            </DataTableIconActionButton>
                            <DataTableIconActionButton
                              type="button"
                              tone="danger"
                              aria-label={t("Delete fiscal document")}
                              onClick={() => setPendingDelete(record)}
                            >
                              <Trash2 />
                            </DataTableIconActionButton>
                          </DataTableActionsGroup>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </FieldSection>

          <FieldSection title={editing ? t("Edit fiscal document") : t("Record fiscal document")} className="md:grid-cols-1">
            <div className="grid gap-4 sm:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="fiscal-channel">{t("Channel")}</FieldLabel>
                <Select value={form.channel} onValueChange={(value) => setForm((f) => ({ ...f, channel: value as FiscalDocumentChannel }))}>
                  <SelectTrigger id="fiscal-channel" aria-label={t("Channel")}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {(Object.keys(FISCAL_DOCUMENT_CHANNELS) as FiscalDocumentChannel[]).map((channel) => (
                      <SelectItem key={channel} value={channel}>
                        {t(FISCAL_DOCUMENT_CHANNELS[channel])}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field>
                <FieldLabel htmlFor="fiscal-number">
                  {t("Document number")} <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <Input
                  id="fiscal-number"
                  aria-label={t("Document number")}
                  value={form.documentNumber}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, documentNumber: e.target.value }));
                    if (errors.documentNumber) setErrors((current) => ({ ...current, documentNumber: undefined }));
                  }}
                  maxLength={200}
                  aria-required="true"
                  aria-invalid={errors.documentNumber ? true : undefined}
                  aria-describedby={errors.documentNumber ? "fiscal-number-error" : undefined}
                />
                {errors.documentNumber && <FieldError id="fiscal-number-error">{errors.documentNumber}</FieldError>}
              </Field>
              <Field>
                <FieldLabel htmlFor="fiscal-mark">
                  {t("Authority mark")} <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <Input
                  id="fiscal-mark"
                  aria-label={t("Authority mark")}
                  value={form.authorityMark}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, authorityMark: e.target.value }));
                    if (errors.authorityMark) setErrors((current) => ({ ...current, authorityMark: undefined }));
                  }}
                  maxLength={200}
                  aria-required="true"
                  aria-invalid={errors.authorityMark ? true : undefined}
                  aria-describedby={errors.authorityMark ? "fiscal-mark-error" : undefined}
                />
                {errors.authorityMark && <FieldError id="fiscal-mark-error">{errors.authorityMark}</FieldError>}
              </Field>
            </div>
          </FieldSection>

          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={editing ? stopEdit : onClose} disabled={busy}>
              <X />
              {editing ? t("Cancel") : t("Close")}
            </Button>
            <Button type="submit" loading={busy}>
              {editing ? <Save /> : <Plus />}
              {editing ? t("Save changes") : t("Record fiscal document")}
            </Button>
          </FormDialogFooter>
        </form>
        <DeleteConfirmDialog
          open={pendingDelete !== null}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => void remove()}
          isLoading={deleting}
          title={t("Delete fiscal document")}
          description={t("This removes the record from this business file. The document you issued is not affected.")}
          itemName={pendingDelete?.documentNumber}
        />
      </FormDialogShell>
    </Dialog>
  );
}
