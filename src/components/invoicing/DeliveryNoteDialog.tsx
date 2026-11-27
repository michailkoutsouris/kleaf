import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import { FileText, Loader2, X } from "@/components/ui/phosphor-icons";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { BUSINESS_PROFILE_PATH, issueFailureToast } from "@/components/invoicing/issue-failure";
import { t } from "@/lib/i18n";
import {
  createDeliveryNote,
  invoiceDisplayNumber,
  type DeliveryPurpose,
} from "@/lib/invoices-storage";
import { businessToday } from "@/lib/formats";

export const DELIVERY_PURPOSE_LABELS: Record<DeliveryPurpose, string> = {
  sale: "Sale",
  return: "Return",
  storage: "Storage",
  internal_transfer: "Internal transfer",
};

interface DeliveryNoteDialogProps {
  open: boolean;
  onClose: () => void;
  /** The customer sale being shipped. */
  saleId: string | null;
  /** Optional summary of the sale shown above the form. */
  saleSummary?: ReactNode;
}

const todayIso = businessToday;

/**
 * Issues a δελτίο αποστολής (delivery note) for a customer sale — a numbered
 * DA-series document created BEFORE the goods move. Loading/unloading
 * addresses default server-side to the organization / customer address.
 */
export function DeliveryNoteDialog({
  open,
  onClose,
  saleId,
  saleSummary,
}: DeliveryNoteDialogProps) {
  const { toast } = useToast();
  const navigate = useNavigate();
  const [vehiclePlate, setVehiclePlate] = useState("");
  const [purpose, setPurpose] = useState<DeliveryPurpose>("sale");
  const [dispatchDate, setDispatchDate] = useState(todayIso());
  const [loadingAddress, setLoadingAddress] = useState("");
  const [unloadingAddress, setUnloadingAddress] = useState("");
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setVehiclePlate("");
    setPurpose("sale");
    setDispatchDate(todayIso());
    setLoadingAddress("");
    setUnloadingAddress("");
    setNotes("");
  }, [open]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!saleId) return;
    setBusy(true);
    try {
      const created = await createDeliveryNote(saleId, {
        vehiclePlate: vehiclePlate.trim() || undefined,
        purpose,
        dispatchDate,
        loadingAddress: loadingAddress.trim() || undefined,
        unloadingAddress: unloadingAddress.trim() || undefined,
        notes: notes.trim() || undefined,
      });
      toast({
        title: t("Delivery note issued"),
        description: invoiceDisplayNumber(created),
      });
      onClose();
    } catch (error) {
      toast(issueFailureToast(t("Couldn't issue the delivery note"), error, () => navigate(BUSINESS_PROFILE_PATH)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => (!next ? onClose() : undefined)}>
      <FormDialogShell
        module="invoicing"
        title={t("Issue delivery note")}
        description={t(
          "A numbered transport document issued before the goods move.",
        )}
        contentClassName="sm:max-w-xl"
      >
        <form className="space-y-4" onSubmit={submit}>
          {saleSummary ? (
            <div className="korvin-dialog-surface p-3 text-sm">{saleSummary}</div>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="da-plate">{t("Vehicle plate")}</FieldLabel>
              <Input
                id="da-plate"
                value={vehiclePlate}
                placeholder={t("e.g. ΑΒΧ-1234")}
                onChange={(e) => setVehiclePlate(e.target.value)}
                maxLength={20}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="da-purpose">
                {t("Movement purpose")}
              </FieldLabel>
              <Select
                value={purpose}
                onValueChange={(v) => setPurpose(v as DeliveryPurpose)}
              >
                <SelectTrigger id="da-purpose">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(
                    Object.keys(DELIVERY_PURPOSE_LABELS) as DeliveryPurpose[]
                  ).map((value) => (
                    <SelectItem key={value} value={value}>
                      {t(DELIVERY_PURPOSE_LABELS[value])}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="da-dispatch">{t("Dispatch date")}</FieldLabel>
            <Input
              id="da-dispatch"
              type="date"
              value={dispatchDate}
              onChange={(e) => setDispatchDate(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="da-loading">
              {t("Loading address")}
            </FieldLabel>
            <Input
              id="da-loading"
              value={loadingAddress}
              placeholder={t("Defaults to the organization address")}
              onChange={(e) => setLoadingAddress(e.target.value)}
              maxLength={500}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="da-unloading">
              {t("Unloading address")}
            </FieldLabel>
            <Input
              id="da-unloading"
              value={unloadingAddress}
              placeholder={t("Defaults to the customer address")}
              onChange={(e) => setUnloadingAddress(e.target.value)}
              maxLength={500}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="da-notes">{t("Notes")}</FieldLabel>
            <Textarea
              id="da-notes"
              value={notes}
              placeholder={t("Optional")}
              onChange={(e) => setNotes(e.target.value)}
              maxLength={2000}
              rows={2}
            />
          </Field>
          <FormDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={busy}
            >
              <X />
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={busy || !saleId}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText />}
              {busy ? t("Issuing…") : t("Issue delivery note")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </Dialog>
  );
}
