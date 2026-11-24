import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import {
  Building2,
  CheckCircle2,
  Loader2,
  Lock,
  Plus,
  Search,
  X,
} from "@/components/ui/phosphor-icons";

import { Button } from "@/components/ui/button";
import { AddressAutocomplete } from "@/components/ui/address-autocomplete";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import { useAuth } from "@/context/AuthContext";
import { authClient } from "@/lib/auth-client";
import { useToast } from "@/hooks/use-toast";
import { getLanguage, t } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  addressValueToOrganizationFields,
  buildOrganizationAddressValue,
} from "@/shared/address";
import {
  getFirstErrorMessage,
  organizationCreateSchema,
  type OrganizationCreateInput,
} from "@/lib/validation";

const GEMI_LOOKUP_TIMEOUT_MS = 15_000;

interface OrganizationFormData {
  companyName: string;
  taxId: string;
  gemiNumber: string;
  gemiOffice: string;
  businessProfession: string;
  street: string;
  streetNumber: string;
  city: string;
  postalCode: string;
  region: string;
}

type GemiField = keyof OrganizationFormData;

const emptyForm: OrganizationFormData = {
  companyName: "",
  taxId: "",
  gemiNumber: "",
  gemiOffice: "",
  businessProfession: "",
  street: "",
  streetNumber: "",
  city: "",
  postalCode: "",
  region: "",
};

function getLookupValue(
  source: Record<string, unknown>,
  key: string,
): string | null {
  const value = source[key];
  if (value == null) return null;
  if (typeof value === "string" || typeof value === "number") {
    const normalized = String(value).trim();
    return normalized || null;
  }
  if (typeof value === "object") {
    const describedValue =
      (value as { descr?: unknown; description?: unknown }).descr ??
      (value as { descr?: unknown; description?: unknown }).description;
    if (
      typeof describedValue === "string" ||
      typeof describedValue === "number"
    ) {
      const normalized = String(describedValue).trim();
      return normalized || null;
    }
  }
  return null;
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\w\s-]/g, "")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80);
}

interface OrganizationCreateDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}


export default function OrganizationCreateDialog({
  open,
  onOpenChange,
}: OrganizationCreateDialogProps) {
  const { activateOrganization } = useAuth();
  const { toast } = useToast();
  const [afmInput, setAfmInput] = useState("");
  const [addressSearchInput, setAddressSearchInput] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookupSuccess, setLookupSuccess] = useState(false);
  const [lockedFields, setLockedFields] = useState<Set<GemiField>>(new Set());
  const [registryManaged, setRegistryManaged] = useState(false);
  const [registrySource, setRegistrySource] = useState<"gemi" | undefined>(
    undefined,
  );
  const [submitting, setSubmitting] = useState(false);

  const form = useForm<OrganizationFormData, unknown, OrganizationCreateInput>({
    resolver: zodResolver(organizationCreateSchema),
    defaultValues: emptyForm,
    mode: "onSubmit",
  });
  const { watch, setValue, handleSubmit, reset } = form;

  const formData = watch();

  useEffect(() => {
    if (open) {
      reset(emptyForm);
      setAfmInput("");
      setAddressSearchInput("");
      setLookupSuccess(false);
      setLockedFields(new Set());
      setRegistryManaged(false);
      setRegistrySource(undefined);
    }
  }, [open, reset]);

  const formBusy = lookupLoading || submitting;
  const addressLanguage = getLanguage() === "el" ? "el" : "en";

  const updateField = (field: GemiField, value: string) => {
    setValue(field, value, { shouldValidate: false });
  };

  const isFieldLocked = (field: GemiField): boolean => lockedFields.has(field);
  const addressFieldsLocked =
    isFieldLocked("street") ||
    isFieldLocked("streetNumber") ||
    isFieldLocked("city") ||
    isFieldLocked("postalCode") ||
    isFieldLocked("region");

  const handleClose = () => onOpenChange(false);

  const handleBusinessLookup = async () => {
    if (!afmInput.trim()) {
      toast({
        title: t("Validation error"),
        description: t("GEMI number is required"),
        variant: "destructive",
      });
      return;
    }

    setLookupLoading(true);
    setLookupSuccess(false);
    setLockedFields(new Set());
    setRegistryManaged(false);
    setRegistrySource(undefined);

    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = window.setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, GEMI_LOOKUP_TIMEOUT_MS);

    try {
      const res = await fetch(
        `/api/business-registry/lookup/${encodeURIComponent(afmInput.trim())}`,
        {
          credentials: "include",
          signal: controller.signal,
        },
      );

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        toast({
          title: t("GEMI Lookup"),
          description:
            errData.error ||
            t("GEMI lookup failed. Please try again or enter data manually."),
          variant: "destructive",
        });
        return;
      }

      const data = await res.json();
      const populated: Partial<OrganizationFormData> = {};
      const locked = new Set<GemiField>();

      const fieldMap: Array<{ key: GemiField; sources: string[] }> = [
        { key: "companyName", sources: ["companyName", "company_name"] },
        { key: "taxId", sources: ["taxId", "tax_id"] },
        {
          key: "gemiOffice",
          sources: ["gemiOffice", "gemi_office", "taxOffice", "tax_office"],
        },
        {
          key: "businessProfession",
          sources: ["businessProfession", "business_profession"],
        },
        { key: "street", sources: ["street"] },
        { key: "streetNumber", sources: ["streetNumber", "street_number"] },
        { key: "city", sources: ["city"] },
        { key: "postalCode", sources: ["postalCode", "postal_code"] },
        { key: "region", sources: ["region"] },
      ];

      for (const { key, sources } of fieldMap) {
        for (const src of sources) {
          const resolvedValue = getLookupValue(data, src);
          if (resolvedValue) {
            populated[key] = resolvedValue;
            locked.add(key);
            break;
          }
        }
      }

      populated.taxId = getLookupValue(data, "taxId") || afmInput.trim();
      locked.add("taxId");

      const resolvedGemiNumber = getLookupValue(data, "gemiNumber");
      if (resolvedGemiNumber) {
        populated.gemiNumber = resolvedGemiNumber;
        locked.add("gemiNumber");
      }

      for (const [key, value] of Object.entries(populated)) {
        setValue(key as GemiField, value ?? "", { shouldValidate: false });
      }
      setLockedFields(locked);
      setRegistryManaged(true);
      setRegistrySource("gemi");
      setLookupSuccess(true);
    } catch (caughtError) {
      if (
        timedOut ||
        (caughtError instanceof DOMException &&
          caughtError.name === "AbortError")
      ) {
        toast({
          title: t("GEMI Lookup"),
          description: t(
            "Business registry lookup timed out. Please try again or enter details manually.",
          ),
          variant: "destructive",
        });
      } else {
        toast({
          title: t("GEMI Lookup"),
          description: t("Network error. Please try again."),
          variant: "destructive",
        });
      }
    } finally {
      window.clearTimeout(timeoutId);
      setLookupLoading(false);
    }
  };

  const onSubmit = async (data: OrganizationCreateInput) => {
    setSubmitting(true);

    try {
      const slug = slugify(data.companyName) || `org-${Date.now()}`;
      const result = await authClient.organization.create({
        name: data.companyName,
        slug,
        metadata: {
          companyName: data.companyName,
          taxId: data.taxId,
          gemiNumber: data.gemiNumber ?? "",
          gemiOffice: data.gemiOffice ?? "",
          businessProfession: data.businessProfession ?? "",
          street: data.street ?? "",
          streetNumber: data.streetNumber ?? "",
          city: data.city ?? "",
          postalCode: data.postalCode ?? "",
          region: data.region ?? "",
          registryManaged,
          ...(registrySource ? { registrySource } : {}),
        },
      });

      if (result.error) {
        toast({
          title: t("Couldn't save changes"),
          description:
            result.error.message || t("Failed to create organization"),
          variant: "destructive",
        });
        return;
      }

      const organizationId = result.data?.id;
      if (organizationId) {
        const activationResult = await activateOrganization(organizationId);
        if (!activationResult.success) {
          toast({
            title: t("Couldn't save changes"),
            description:
              activationResult.error || t("Failed to create organization"),
            variant: "destructive",
          });
          return;
        }
      }
      handleClose();
    } catch (err: unknown) {
      toast({
        title: t("Couldn't save changes"),
        description:
          err instanceof Error
            ? err.message
            : t("Failed to create organization"),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const onInvalid = (errors: unknown) => {
    toast({
      title: t("Validation error"),
      description: getFirstErrorMessage(errors) ?? t("Validation failed"),
      variant: "destructive",
    });
  };

  const renderLockedInput = (
    field: GemiField,
    label: string,
    placeholder: string,
    opts?: { required?: boolean; className?: string },
  ) => {
    const locked = isFieldLocked(field);
    return (
      <Field className={opts?.className}>
        <FieldLabel htmlFor={field}>
          {label}
          {opts?.required ? (
            <span className="korvin-dialog-required">*</span>
          ) : null}
        </FieldLabel>
        <div className="relative">
          <Input
            id={field}
            placeholder={placeholder}
            value={formData[field]}
            onChange={(e) => updateField(field, e.target.value)}
            disabled={formBusy || locked}
            required={opts?.required}
            className={cn(locked && "pr-8 opacity-75")}
          />
          {locked ? (
            <Lock className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          ) : null}
        </div>
      </Field>
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <FormDialogShell
        titleIcon={<Building2 className="h-6 w-6" />}
        title={t("Create Organization")}
        contentClassName="max-w-3xl"
      >
        <form onSubmit={handleSubmit(onSubmit, onInvalid)}>
          {/* Fields wrapper — space-y-4 scoped to fields only */}
          <div className="space-y-4">
            {/* GEMI Lookup panel */}
            <div className="space-y-3 rounded-lg border border-border bg-secondary/20 p-4">
              <p className="text-sm font-medium text-foreground">
                {t("GEMI Lookup")}
                <span className="ml-2 text-xs font-normal text-muted-foreground">
                  ({t("Optional")})
                </span>
              </p>
              <p className="text-xs text-muted-foreground">
                {t(
                  "Enter your GEMI code to auto-fill, or fill in the details manually below",
                )}
              </p>

              <div className="flex gap-2">
                <Input
                  id="afmLookup"
                  placeholder={t("Enter AFM")}
                  value={afmInput}
                  onChange={(e) => setAfmInput(e.target.value)}
                  disabled={formBusy}
                  className="flex-1"
                />
                <Button
                  type="button"
                  variant="secondary"
                  onClick={handleBusinessLookup}
                  disabled={formBusy || !afmInput.trim()}
                >
                  {lookupLoading ? (
                    <>
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      {t("Searching...")}
                    </>
                  ) : (
                    <>
                      <Search className="mr-1.5 h-3.5 w-3.5" />
                      {t("Search")}
                    </>
                  )}
                </Button>
              </div>

              {lookupSuccess ? (
                <div className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-emerald-500">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  <p className="text-xs">
                    {t(
                      "Business data loaded successfully. Review and submit below.",
                    )}
                  </p>
                </div>
              ) : null}
            </div>

            {lookupSuccess ? (
              <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                <Lock className="h-3 w-3" />
                {t("Auto-filled from GEMI registry")}
              </div>
            ) : null}

            {renderLockedInput(
              "companyName",
              t("Company Name"),
              t("Enter company name"),
              { required: true },
            )}

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {renderLockedInput("taxId", t("Tax ID"), t("Enter tax ID"), {
                required: true,
              })}
              {renderLockedInput(
                "gemiNumber",
                t("GEMI Number"),
                t("Enter GEMI number"),
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {renderLockedInput(
                "gemiOffice",
                t("Competent GEMI Service"),
                t("Enter competent GEMI service"),
              )}
              {renderLockedInput(
                "businessProfession",
                t("Business Profession"),
                t("Enter business profession"),
              )}
            </div>

            <Field>
              <FieldLabel
                htmlFor="organization-dialog-address"
              >
                {t("Address")}
              </FieldLabel>
              <AddressAutocomplete
                id="organization-dialog-address"
                address={buildOrganizationAddressValue(
                  formData,
                  addressLanguage,
                )}
                setAddress={(nextAddress) => {
                  const fields = addressValueToOrganizationFields(nextAddress);
                  for (const [key, value] of Object.entries(fields)) {
                    setValue(key as GemiField, value ?? "", {
                      shouldValidate: false,
                    });
                  }
                }}
                searchInput={addressSearchInput}
                setSearchInput={setAddressSearchInput}
                dialogTitle={t("Address details")}
                placeholder={t("Enter street address")}
                disabled={formBusy || addressFieldsLocked}
                showCountryField={false}
              />
            </Field>
          </div>

          {/* Footer — OUTSIDE space-y-4 so mt-8 is not overridden */}
          <FormDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={handleClose}
              disabled={formBusy}
            >
              <X />
              {t("Cancel")}
            </Button>
            <Button
              type="submit"
              disabled={
                formBusy ||
                !formData.companyName.trim() ||
                !formData.taxId.trim()
              }
            >
              {submitting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {t("Creating organization...")}
                </>
              ) : (
                <>
                  <Plus />
                  {t("Create Organization")}
                </>
              )}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </Dialog>
  );
}
