import { useEffect, useState, type FormEvent } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DataTableActionsGroup, DataTableIconActionButton } from "@/components/ui/data-table-actions";
import { DataTableCodeText } from "@/components/ui/data-table-content";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { AlertTriangle, Loader2, Pencil, Plus, Save, Trash2, X } from "@/components/ui/phosphor-icons";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useToast } from "@/hooks/use-toast";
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
  const { data: records } = useRpcQuery<FiscalDocumentRecord[]>(api.fiscalDocuments.listFiscalDocuments, target ?? {}, {
    enabled: open && target != null,
  });

  const targetId = target?.saleId ?? target?.invoiceId;
  useEffect(() => {
    if (!open) return;
    setForm(EMPTY);
    setEditing(null);
  }, [open, targetId]);

  const startEdit = (record: FiscalDocumentRecord) => {
    setEditing(record);
    setForm({ channel: record.channel, documentNumber: record.documentNumber, authorityMark: record.authorityMark });
  };
  const stopEdit = () => {
    setEditing(null);
    setForm(EMPTY);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!target || busy) return;
    const fields = { channel: form.channel, documentNumber: form.documentNumber.trim(), authorityMark: form.authorityMark.trim() };
    if (!fields.documentNumber || !fields.authorityMark) return;
    setBusy(true);
    try {
      await saveFiscalDocument(editing ? { id: editing.id, expectedVersion: editing.version, ...fields } : { ...fields, ...target });
      toast({ title: editing ? t("Fiscal document updated") : t("Fiscal document recorded"), description: fields.documentNumber });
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

  const remove = async (record: FiscalDocumentRecord) => {
    try {
      await deleteFiscalDocument(record.id);
      if (editing?.id === record.id) stopEdit();
      toast({ title: t("Fiscal document deleted"), description: record.documentNumber });
    } catch (error) {
      toast({
        title: t("Couldn't delete the fiscal document"),
        description: error instanceof Error ? error.message : t("Please try again."),
        variant: "destructive",
      });
    }
  };

  const listed = records ?? [];
  const canSubmit = Boolean(form.documentNumber.trim() && form.authorityMark.trim()) && !busy;

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <FormDialogShell
        module="invoicing"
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
        <form onSubmit={submit}>
          <div className="space-y-4">
            {records === undefined ? null : listed.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("No fiscal documents recorded yet.")}</p>
            ) : (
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
                    <TableRow key={record.id}>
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
                          <DataTableIconActionButton aria-label={t("Edit fiscal document")} title={t("Edit fiscal document")} onClick={() => startEdit(record)}>
                            <Pencil className="h-4 w-4" />
                          </DataTableIconActionButton>
                          <DataTableIconActionButton
                            tone="danger"
                            aria-label={t("Delete fiscal document")}
                            title={t("Delete fiscal document")}
                            onClick={() => void remove(record)}
                          >
                            <Trash2 className="h-4 w-4" />
                          </DataTableIconActionButton>
                        </DataTableActionsGroup>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            )}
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
                  onChange={(e) => setForm((f) => ({ ...f, documentNumber: e.target.value }))}
                  maxLength={200}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="fiscal-mark">
                  {t("Authority mark")} <span className="korvin-dialog-required">*</span>
                </FieldLabel>
                <Input
                  id="fiscal-mark"
                  aria-label={t("Authority mark")}
                  value={form.authorityMark}
                  onChange={(e) => setForm((f) => ({ ...f, authorityMark: e.target.value }))}
                  maxLength={200}
                />
              </Field>
            </div>
          </div>
          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={editing ? stopEdit : onClose}>
              <X className="h-4 w-4" />
              {editing ? t("Cancel") : t("Close")}
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : editing ? <Save className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
              {editing ? t("Save changes") : t("Record fiscal document")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </Dialog>
  );
}
