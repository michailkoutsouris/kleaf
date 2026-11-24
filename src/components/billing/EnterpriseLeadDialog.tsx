import { useState, type FormEvent } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogClose } from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Loader2, PaperPlaneRight, X } from "@/components/ui/phosphor-icons";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { CAPTCHA_ENABLED, executeTurnstileInvisible } from "@/lib/turnstile";
import { submitEnterpriseLead } from "@/lib/billing-storage";

interface EnterpriseLeadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const emptyForm = {
  companyName: "",
  contactName: "",
  email: "",
  phone: "",
  seatsEstimate: "",
  orgsEstimate: "",
  message: "",
};

const optionalNumber = (value: string) => {
  const trimmed = value.trim();
  return trimmed ? Number(trimmed) : null;
};

export function EnterpriseLeadDialog({
  open,
  onOpenChange,
}: EnterpriseLeadDialogProps) {
  const { toast } = useToast();
  const [form, setForm] = useState(emptyForm);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const update = (field: keyof typeof emptyForm, value: string) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    const seatsEstimate = optionalNumber(form.seatsEstimate);
    const orgsEstimate = optionalNumber(form.orgsEstimate);
    if (
      (seatsEstimate != null && !Number.isFinite(seatsEstimate)) ||
      (orgsEstimate != null && !Number.isFinite(orgsEstimate))
    ) {
      setError(t("Seats and organizations must be numbers."));
      return;
    }
    setBusy(true);
    try {
      const turnstileToken = CAPTCHA_ENABLED
        ? await executeTurnstileInvisible()
        : null;
      await submitEnterpriseLead({
        companyName: form.companyName.trim(),
        contactName: form.contactName.trim() || null,
        email: form.email.trim(),
        phone: form.phone.trim() || null,
        seatsEstimate,
        orgsEstimate,
        message: form.message.trim() || null,
        source: "pricing",
        turnstileToken,
      });
      toast({
        title: t("Request sent"),
        description: t("Sales will follow up by email."),
      });
      setForm(emptyForm);
      onOpenChange(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("Please try again."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FormDialogShell
        title={t("Contact sales")}
        description={t("Tell us what you need for an Enterprise plan.")}
        contentClassName="sm:max-w-lg"
      >
        <form className="space-y-4" onSubmit={submit}>
          <Field>
            <FieldLabel htmlFor="enterprise-company">{t("Company")}</FieldLabel>
            <Input
              id="enterprise-company"
              value={form.companyName}
              onChange={(event) => update("companyName", event.target.value)}
              required
              maxLength={200}
            />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel htmlFor="enterprise-name">{t("Name")}</FieldLabel>
              <Input
                id="enterprise-name"
                value={form.contactName}
                onChange={(event) => update("contactName", event.target.value)}
                maxLength={200}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="enterprise-email">{t("Email")}</FieldLabel>
              <Input
                id="enterprise-email"
                type="email"
                value={form.email}
                onChange={(event) => update("email", event.target.value)}
                required
                maxLength={320}
              />
            </Field>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field>
              <FieldLabel htmlFor="enterprise-phone">{t("Phone")}</FieldLabel>
              <Input
                id="enterprise-phone"
                value={form.phone}
                onChange={(event) => update("phone", event.target.value)}
                maxLength={80}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="enterprise-seats">{t("Seats")}</FieldLabel>
              <Input
                id="enterprise-seats"
                inputMode="numeric"
                min={1}
                type="number"
                value={form.seatsEstimate}
                onChange={(event) => update("seatsEstimate", event.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="enterprise-orgs">{t("Organizations")}</FieldLabel>
              <Input
                id="enterprise-orgs"
                inputMode="numeric"
                min={1}
                type="number"
                value={form.orgsEstimate}
                onChange={(event) => update("orgsEstimate", event.target.value)}
              />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="enterprise-message">{t("Message")}</FieldLabel>
            <Textarea
              id="enterprise-message"
              value={form.message}
              onChange={(event) => update("message", event.target.value)}
              maxLength={5000}
            />
          </Field>
          {error ? <FieldError>{error}</FieldError> : null}
          <FormDialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={busy}>
                <X />
                {t("Cancel")}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={busy}>
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <PaperPlaneRight />
              )}
              {busy ? t("Sending…") : t("Send request")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </Dialog>
  );
}
