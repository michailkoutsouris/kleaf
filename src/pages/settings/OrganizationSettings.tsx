import { useEffect, useRef, useState } from "react";
import { Save, X } from "@/components/ui/phosphor-icons";

import { ServicePageShell } from "@/components/services/ServicePageShell";
import { BusinessFileKeys, BusinessFileSecurity } from "@/components/desktop/BusinessFileSecurity";
import { AgentAccessSettingsCard } from "@/components/settings/AgentAccessSettingsCard";
import { BackupSettingsCard } from "@/components/settings/BackupSettingsCard";
import { SettingsCashRegisterSection } from "@/components/settings/SettingsSections";
import { BusinessTimeZoneSettingsCard } from "@/components/settings/BusinessTimeZoneSettingsCard";
import { DocumentNoticeSettingsCard } from "@/components/settings/DocumentNoticeSettingsCard";
import { DocumentSeriesSettingsCard } from "@/components/settings/DocumentSeriesSettingsCard";
import { FormatsSettingsCard } from "@/components/settings/FormatsSettingsCard";
import { IdlePeriodSettingsCard } from "@/components/settings/IdlePeriodSettingsCard";
import { UpdateSettingsCard } from "@/components/settings/UpdateSettingsCard";
import { PaymentSettingsCard } from "@/components/settings/PaymentSettingsCard";
import { ProcurementSettingsCard } from "@/components/settings/ProcurementSettingsCard";
import { TaxSettingsCard } from "@/components/settings/TaxSettingsCard";
import { useToast } from "@/hooks/use-toast";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";
import { desktop } from "@/lib/desktop";
import { t } from "@/lib/i18n";
import { businessProfileSchema, validateInput } from "@/lib/validation";
import {
  DEFAULT_SETTINGS,
  saveBusinessProfile,
  saveSettings,
  type BusinessProfile,
  type Settings,
} from "@/lib/storage";
import { Button } from "@/components/ui/button";
import {
  SettingsPanel,
  SettingsRow,
  SettingsSection,
  SettingsStack,
} from "@/components/ui/settings-panel";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { formatMoney } from "@/shared/currency";

const EMPTY_PROFILE: BusinessProfile = {
  companyName: "",
  taxId: "",
  taxOffice: "",
  gemiNumber: "",
  gemiOffice: "",
  businessProfession: "",
  street: "",
  streetNumber: "",
  city: "",
  postalCode: "",
  region: "",
};

const OrganizationSettings = () => {
  const { toast } = useToast();

  // Business profile: the issuer details, read and saved through the local service.
  const { data: savedProfile } = useRpcQuery<BusinessProfile & { version: number }>(
    api.businessProfile.getBusinessProfile,
  );
  // True from the first change until it is saved or discarded: the saved profile is not reloaded over it.
  const [editMode, setEditMode] = useState(false);
  const [metadata, setMetadata] = useState<BusinessProfile>(EMPTY_PROFILE);
  const [saving, setSaving] = useState(false);

  // Base register amount and the business currency, from the business file.
  const { data: savedSettings } = useRpcQuery<Settings>(api.settings.getSettings, {});
  const [baseAmount, setBaseAmount] = useState(
    DEFAULT_SETTINGS.baseRegisterAmount,
  );
  const [organizationCurrency, setOrganizationCurrency] = useState<string | null>(
    DEFAULT_SETTINGS.currency,
  );
  const [savingBaseAmount, setSavingBaseAmount] = useState(false);

  // Show the saved profile whenever the owner is not editing it.
  useEffect(() => {
    if (savedProfile && !editMode) {
      setMetadata({ ...EMPTY_PROFILE, ...savedProfile });
    }
  }, [savedProfile, editMode]);

  useEffect(() => {
    if (savedSettings) {
      setBaseAmount(savedSettings.baseRegisterAmount ?? DEFAULT_SETTINGS.baseRegisterAmount);
      setOrganizationCurrency(savedSettings.currency ?? null);
    }
  }, [savedSettings]);

  const handleSaveMetadata = async () => {
    const validation = validateInput(businessProfileSchema, metadata);
    if (!validation.success || !validation.data) {
      toast({
        title: t("Couldn't save changes"),
        description: validation.error,
        variant: "destructive",
      });
      return;
    }

    setSaving(true);
    try {
      await saveBusinessProfile(validation.data, savedProfile?.version ?? 0);
      setEditMode(false);
      toast({ title: t("Business profile saved") });
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description: error instanceof Error ? error.message : t("Failed to save settings"),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const financialDirty =
    savedSettings !== undefined &&
    (baseAmount !== (savedSettings.baseRegisterAmount ?? DEFAULT_SETTINGS.baseRegisterAmount) ||
      organizationCurrency !== (savedSettings.currency ?? null));

  const handleSaveBaseAmount = async () => {
    setSavingBaseAmount(true);
    try {
      await saveSettings({
        baseRegisterAmount: baseAmount,
        currency: organizationCurrency,
      });
      toast({
        title: t("Financial settings updated"),
        description: formatMoney(baseAmount, organizationCurrency),
      });
    } catch {
      toast({
        title: t("Couldn't save changes"),
        description: t("Failed to save settings"),
        variant: "destructive",
      });
    } finally {
      setSavingBaseAmount(false);
    }
  };

  // One plain, hand-typed field per row; nothing is looked up online.
  const textRow = (
    field: Exclude<keyof BusinessProfile, "businessProfession">,
    title: string,
    description?: string,
  ) => (
    <SettingsRow wideControl title={title} description={description}>
      <Input
        value={metadata[field]}
        onChange={(e) => {
          setMetadata({ ...metadata, [field]: e.target.value });
          setEditMode(true);
        }}
        aria-label={title}
      />
    </SettingsRow>
  );

  // The page's topics, in the order they appear; the bar under the title jumps to each.
  const groups = [
    { id: "settings-business", label: t("Business") },
    { id: "settings-documents", label: t("Documents and taxes") },
    { id: "settings-computer", label: t("This computer") },
    { id: "settings-security", label: t("Security and data") },
  ];
  // The bar marks the group in view: the last one whose top is in the upper third
  // of what shows under the bar, or the last group once the page is scrolled to its end.
  const groupBarRef = useRef<HTMLElement>(null);
  const [currentGroup, setCurrentGroup] = useState(groups[0].id);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      const sections = [...document.querySelectorAll<HTMLElement>("[data-settings-group]")];
      if (!sections.length) return;
      // The page scrolls in the shell's panel (the window itself outside the shell).
      const root = groupBarRef.current?.closest<HTMLElement>("[data-shell-scroll]") ?? document.documentElement;
      const viewBottom = root === document.documentElement ? window.innerHeight : root.getBoundingClientRect().bottom;
      const bar = groupBarRef.current?.getBoundingClientRect();
      const barBottom = bar?.bottom ?? 0;
      // Pinned under the page head's strip, the bar takes a fill; at rest it shows the page image.
      const headBottom = root.querySelector(".korvin-page-head")?.getBoundingClientRect().bottom ?? 0;
      groupBarRef.current?.toggleAttribute("data-stuck", (bar?.top ?? 0) - headBottom < 1);
      const line = barBottom + (viewBottom - barBottom) / 3;
      const atEnd = root.scrollTop > 0 && root.scrollTop + root.clientHeight >= root.scrollHeight - 2;
      let next = sections[0];
      for (const section of sections) if (section.getBoundingClientRect().top <= line) next = section;
      setCurrentGroup((atEnd ? sections[sections.length - 1] : next).id);
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    update();
    // Captured: a scroll event does not bubble, and the panel is what scrolls.
    window.addEventListener("scroll", schedule, { passive: true, capture: true });
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule, { capture: true });
      window.removeEventListener("resize", schedule);
    };
  }, []);
  const jumpTo = (id: string) => {
    const target = document.getElementById(id);
    if (!target) return;
    target.scrollIntoView({ block: "start" });
    target.focus({ preventScroll: true });
  };
  const groupProps = (id: string) => ({
    id,
    "data-settings-group": true,
    tabIndex: -1,
    className: "space-y-8 scroll-mt-[calc(var(--page-strip-h)+3.5rem)] outline-none",
  });

  return (
    <ServicePageShell title={t("Settings")} width="narrow">
      <nav
        ref={groupBarRef}
        aria-label={t("Settings sections")}
        className="sticky top-[var(--page-strip-h)] z-20 -mx-1 -mt-2 flex flex-wrap gap-1 px-1 py-2 data-[stuck]:bg-card/90 data-[stuck]:backdrop-blur"
      >
        {groups.map((group) => (
          <Button
            key={group.id}
            type="button"
            variant="ghost"
            size="sm"
            aria-current={currentGroup === group.id ? "true" : undefined}
            className="aria-[current=true]:bg-secondary aria-[current=true]:text-foreground"
            onClick={() => jumpTo(group.id)}
          >
            {group.label}
          </Button>
        ))}
      </nav>
      <SettingsStack>
        <div {...groupProps("settings-business")}>
          {/* ── Business profile ───────────────────────────────────── */}
          <SettingsSection
            title={t("Business profile")}
            description={t(
              "The issuer details printed on your business documents. All of them are optional.",
            )}
            actions={
              <>
                {editMode ? (
                  <Button variant="outline" onClick={() => setEditMode(false)} disabled={saving}>
                    <X className="h-4 w-4" />
                    {t("Discard changes")}
                  </Button>
                ) : null}
                <Button onClick={handleSaveMetadata} disabled={!editMode} loading={saving}>
                  <Save className="h-4 w-4" />
                  {t("Save details")}
                </Button>
              </>
            }
          >
            <SettingsPanel>
              {textRow(
                "companyName",
                t("Company Name"),
                t("The legal name your business trades under."),
              )}
              {textRow(
                "taxId",
                t("Tax ID (AFM)"),
                t("Printed on every invoice and receipt."),
              )}
              {textRow("taxOffice", t("Tax Office"))}
              {textRow(
                "gemiNumber",
                t("GEMI Number"),
                t("Your business registry number."),
              )}
              {textRow(
                "gemiOffice",
                t("Competent GEMI Service"),
                t("The chamber your registration is filed with."),
              )}

              {/* Stacked + textarea: the activity description runs far longer
                  than the other fields (the full ΚΑΔ wording), so it needs the
                  whole row AND wrapping — a single-line input clips it. */}
              <SettingsRow
                stacked
                title={t("Business Profession")}
                description={t(
                  "The registered activity description for your business.",
                )}
              >
                <Textarea
                  value={metadata.businessProfession}
                  onChange={(e) => {
                    setMetadata({
                      ...metadata,
                      businessProfession: e.target.value,
                    });
                    setEditMode(true);
                  }}
                  rows={2}
                  className="min-h-0 resize-y"
                  aria-label={t("Business Profession")}
                />
              </SettingsRow>

              {textRow(
                "street",
                t("Street"),
                t("Where the business is registered."),
              )}
              {textRow("streetNumber", t("Street Number"))}
              {textRow("city", t("City"))}
              {textRow("postalCode", t("Postal Code"))}
              {textRow("region", t("Region"))}
            </SettingsPanel>
          </SettingsSection>


          {/* ── Cash Register ────────────────────────────────────── */}
          <SettingsCashRegisterSection
            country={savedSettings?.country}
            baseAmount={baseAmount}
            currency={organizationCurrency}
            onBaseAmountChange={setBaseAmount}
            onCurrencyChange={setOrganizationCurrency}
            onSave={handleSaveBaseAmount}
            savingBaseAmount={savingBaseAmount}
            dirty={financialDirty}
          />

          {/* ── Business time zone (the business file's) ─ */}
          <BusinessTimeZoneSettingsCard />
        </div>

        <div {...groupProps("settings-documents")}>
          {/* ── Tax codes and tax groups (seeded from the country preset) ── */}
          <TaxSettingsCard />

          {/* ── Document series: each kind's prefix and yearly restart ── */}
          <DocumentSeriesSettingsCard />

          {/* ── The validity notice documents carry (Other's can be turned off) ── */}
          <DocumentNoticeSettingsCard />

          {/* ── Payments (IRIS/SEPA document QR) ─────── */}
          <PaymentSettingsCard />

          {/* ── Procurement approvals ───────────────── */}
          <ProcurementSettingsCard />
        </div>

        <div {...groupProps("settings-computer")}>
          {/* ── Formats (this computer) ───────────────── */}
          <FormatsSettingsCard />

          {/* ── Updates (desktop app only) ─────────────── */}
          {desktop ? <UpdateSettingsCard api={desktop} /> : null}
        </div>

        <div {...groupProps("settings-security")}>
          {/* ── Passphrase and keyring (desktop app) ─ */}
          <BusinessFileSecurity />

          {/* ── Lock (desktop app only) ───────────────── */}
          {desktop ? <IdlePeriodSettingsCard api={desktop} /> : null}

          {/* ── Backups (desktop app only) ────────────────────────── */}
          <BackupSettingsCard />

          {/* ── Agent access: the local connector and agent grants (desktop app only) ── */}
          {desktop ? <AgentAccessSettingsCard api={desktop} /> : null}

          {/* ── Recovery key and database key: the dangerous settings, last on the page ── */}
          <BusinessFileKeys />
        </div>
      </SettingsStack>
    </ServicePageShell>
  );
};

export default OrganizationSettings;
