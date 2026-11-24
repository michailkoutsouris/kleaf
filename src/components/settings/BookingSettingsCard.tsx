import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";

import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SectionHeader } from "@/components/ui/section-header";
import {
  SettingsPanel,
  SettingsRow as SettingRow,
} from "@/components/ui/settings-panel";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { invalidateRpc } from "@/lib/query-client";
import { createClientMutationId, rpcApi, rpcMutation } from "@/lib/rpc-client";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { cn } from "@/lib/utils";

interface HoursDay {
  open: boolean;
  from: string;
  to: string;
}

interface BookingConfig {
  enabled: boolean;
  token: string | null;
  slotMinutes: number;
  capacity: number;
  leadHours: number;
  cancelNoticeHours: number;
  horizonDays: number;
  locationId: string | null;
  customerSelfManage: boolean;
  backToBack: "off" | "on" | "only";
  bufferMinutes: number;
  durationMode: "exact" | "round";
  anchorMode: "clock" | "open";
  layout: "standard" | "compact";
  template: "classic" | "minimal" | "bold";
  radius: "sharp" | "small" | "large" | "round";
  accentColor: string;
  languages: Array<"el" | "en">;
  defaultLanguage: "el" | "en";
  currency: string;
  timezone: string;
  homeUrl: string;
  logoKey: string | null;
  closures: string[];
  recurringClosures: Array<{ monthDay: string; label?: string }>;
  specialHours: Record<string, HoursDay>;
  hours: Record<string, HoursDay>;
}

function LayoutPreview({ layout }: { layout: BookingConfig["layout"] }) {
  return (
    <div
      className="grid h-24 grid-cols-[minmax(0,1fr)_2.75rem] gap-2 rounded-md border border-border bg-background p-2"
      aria-hidden="true"
    >
      <div className="space-y-1.5 rounded border border-border bg-card p-2">
        <span className="block h-2 w-2 rounded-full bg-primary" />
        <span className="block h-1 w-3/5 rounded bg-foreground/70" />
        <span className="block h-1 w-full rounded bg-muted-foreground/35" />
        <span className="block h-1 w-4/5 rounded bg-muted-foreground/35" />
        <span className="mt-2 block h-2.5 w-full rounded bg-primary" />
      </div>
      {layout === "standard" ? (
        <div className="space-y-1.5 rounded border border-border bg-card p-1.5">
          <span className="block h-1 w-full rounded bg-foreground/60" />
          <span className="block h-1 w-4/5 rounded bg-muted-foreground/30" />
          <span className="block h-1 w-full rounded bg-muted-foreground/30" />
        </div>
      ) : (
        <div className="flex items-center justify-center rounded border border-dashed border-border bg-muted/30">
          <span className="h-6 w-px bg-border" />
        </div>
      )}
    </div>
  );
}

const TEMPLATE_META: Record<
  BookingConfig["template"],
  { title: string; description: string; className: string }
> = {
  classic: {
    title: "Classic",
    description: "Warm, editorial and familiar.",
    className: "bg-[#f7f7f8] text-[#111114]",
  },
  minimal: {
    title: "Minimal",
    description: "Quiet, bright and highly focused.",
    className: "bg-white text-[#161616]",
  },
  bold: {
    title: "Bold",
    description: "Dark, direct and high contrast.",
    className: "bg-[#08080a] text-[#f4f4f6]",
  },
};

function TemplatePreview({
  template,
  accent,
}: {
  template: BookingConfig["template"];
  accent: string;
}) {
  const meta = TEMPLATE_META[template];
  return (
    <div
      className={cn(
        "grid h-28 gap-2 rounded-md border border-border p-3",
        meta.className,
      )}
    >
      <div className="flex items-center gap-2">
        <span
          className="h-3 w-3 rounded-full"
          style={{ backgroundColor: accent }}
        />
        <span className="h-1.5 w-20 rounded bg-current opacity-70" />
      </div>
      <div className="grid gap-1.5">
        <span className="h-5 rounded border border-current/15 bg-current/[0.04]" />
        <span className="h-5 rounded border border-current/15 bg-current/[0.04]" />
      </div>
      <span className="h-3 rounded" style={{ backgroundColor: accent }} />
    </div>
  );
}

/** Inline public-booking settings. Staff availability is intentionally owned
 * by each personnel record; legacy organization hours/location remain stored
 * for backward compatibility but are not exposed as scheduling controls. */
export function BookingSettingsCard() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const { data } = useRpcQuery<{ booking?: BookingConfig }>(
    api.settings.getSettings,
    {},
  );
  const [config, setConfig] = useState<BookingConfig | null>(null);
  const [saving, setSaving] = useState(false);
  const [logoBusy, setLogoBusy] = useState(false);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const logoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (data?.booking && !config) setConfig(data.booking);
  }, [data?.booking, config]);

  if (!config) return null;

  const url = config.token
    ? `${window.location.origin}/book/${config.token}`
    : null;
  const patch = (next: Partial<BookingConfig>) =>
    setConfig((current) => (current ? { ...current, ...next } : current));

  const onSave = async () => {
    setSaving(true);
    try {
      const result = await rpcMutation<{ booking: BookingConfig }>(
        rpcApi.settings.updateBookingSettings,
        {
          enabled: config.enabled,
          slotMinutes: config.slotMinutes,
          capacity: config.capacity,
          leadHours: config.leadHours,
          cancelNoticeHours: config.cancelNoticeHours,
          horizonDays: config.horizonDays,
          customerSelfManage: config.customerSelfManage,
          backToBack: config.backToBack,
          bufferMinutes: config.bufferMinutes,
          durationMode: config.durationMode,
          anchorMode: config.anchorMode,
          layout: config.layout,
          template: config.template,
          radius: config.radius,
          accentColor: config.accentColor,
          languages: config.languages,
          defaultLanguage: config.defaultLanguage,
          bookingCurrency: config.currency,
          timezone: config.timezone,
          homeUrl: config.homeUrl,
          logoKey: config.logoKey,
          closures: config.closures,
          recurringClosures: config.recurringClosures,
          specialHours: config.specialHours,
          clientMutationId: createClientMutationId(),
        },
      );
      setConfig(result.booking);
      invalidateRpc([rpcApi.settings.getSettings]);
      toast({
        title: t("Changes saved"),
        description: t("Public booking rules and availability were updated."),
      });
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  const uploadLogo = async (file: File) => {
    if (
      !file.type.match(/^image\/(jpeg|png|webp)$/) ||
      file.size > 400 * 1024
    ) {
      toast({
        title: t("Couldn't upload logo"),
        description: t("Use a JPEG, PNG or WebP image up to 400 KB."),
        variant: "destructive",
      });
      return;
    }
    setLogoBusy(true);
    try {
      const uploadUrl = await rpcMutation<string>(
        rpcApi.media.generateAvatarUploadUrl,
        {},
      );
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: { "content-type": file.type },
        body: file,
      });
      if (!response.ok) throw new Error(t("Logo upload failed."));
      const body = (await response.json()) as { storageId?: string };
      if (!body.storageId) throw new Error(t("Logo upload failed."));
      patch({ logoKey: body.storageId });
      if (logoPreview?.startsWith("blob:")) URL.revokeObjectURL(logoPreview);
      setLogoPreview(URL.createObjectURL(file));
    } catch (error) {
      toast({
        title: t("Couldn't upload logo"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setLogoBusy(false);
      if (logoInputRef.current) logoInputRef.current.value = "";
    }
  };

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <SectionHeader
          title={t("Public booking page")}
          description={t(
            "Publish a customer-facing page that writes confirmed bookings directly to the staff schedule.",
          )}
        />
        <SettingsPanel>
          <SettingRow
            title={t("Online booking")}
            description={t(
              "Turn the booking page on when services, staff and working hours are ready.",
            )}
          >
            <Switch
              checked={config.enabled}
              onCheckedChange={(enabled) => patch({ enabled })}
              aria-label={t("Online booking")}
            />
          </SettingRow>
          {config.enabled && url ? (
            <SettingRow
              title={t("Public link")}
              description={t(
                "Share this stable link with customers or add it to your website.",
              )}
              stacked
            >
              <div className="flex flex-col gap-2 sm:flex-row">
                <code className="min-w-0 flex-1 truncate rounded-md border border-border bg-background px-3 py-2 text-xs">
                  {url}
                </code>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => {
                    void navigator.clipboard.writeText(url);
                    toast({
                      title: t("Share link copied"),
                      description: t(
                        "The public booking link is ready to share.",
                      ),
                    });
                  }}
                >
                  {t("Copy link")}
                </Button>
                <Button type="button" variant="outline" asChild>
                  <a href={url} target="_blank" rel="noreferrer">
                    {t("Preview page")}
                  </a>
                </Button>
              </div>
            </SettingRow>
          ) : null}
          <SettingRow
            title={t("Staff-owned availability")}
            description={t(
              "Every staff member has their own weekly hours, breaks, date overrides and services. The public page only offers slots from that personal schedule.",
            )}
          >
            <Button
              type="button"
              variant="outline"
              onClick={() => navigate("?tab=staff-schedules")}
            >
              {t("Manage staff schedules")}
            </Button>
          </SettingRow>
        </SettingsPanel>
      </section>

      <section className="space-y-3">
        <SectionHeader
          title={t("Business identity")}
          description={t(
            "The logo, website and visual identity customers see on the public booking page.",
          )}
        />
        <SettingsPanel>
          <SettingRow
            title={t("Business website")}
            description={t(
              "Optional return link shown on the booking and booking-management pages.",
            )}
          >
            <Input
              type="url"
              value={config.homeUrl}
              onChange={(event) => patch({ homeUrl: event.target.value })}
              placeholder="https://www.example.com"
              className="w-full sm:w-72"
              maxLength={200}
            />
          </SettingRow>
          <SettingRow
            title={t("Booking page logo")}
            description={t(
              "JPEG, PNG or WebP up to 400 KB. A transparent 512 × 256 image works best.",
            )}
            stacked
          >
            <div className="flex flex-wrap items-center gap-3">
              {logoPreview || (config.logoKey && config.token) ? (
                <img
                  src={logoPreview || `/api/booking/${config.token}/logo`}
                  alt={t("Booking page logo")}
                  className="h-14 max-w-48 rounded-md border border-border bg-background object-contain p-2"
                />
              ) : (
                <span className="flex h-14 min-w-40 items-center justify-center rounded-md border border-dashed border-border px-4 text-xs text-muted-foreground">
                  {t("No logo")}
                </span>
              )}
              <input
                ref={logoInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void uploadLogo(file);
                }}
              />
              <Button
                type="button"
                variant="outline"
                disabled={logoBusy}
                onClick={() => logoInputRef.current?.click()}
              >
                {config.logoKey ? t("Change logo") : t("Upload logo")}
              </Button>
              {config.logoKey ? (
                <Button
                  type="button"
                  variant="ghost"
                  disabled={logoBusy}
                  onClick={() => {
                    patch({ logoKey: null });
                    setLogoPreview(null);
                  }}
                >
                  {t("Remove logo")}
                </Button>
              ) : null}
            </div>
          </SettingRow>
        </SettingsPanel>
      </section>

      <section className="space-y-3">
        <SectionHeader
          title={t("Appearance and color")}
          description={t(
            "Choose the template, accent, layout and corner style of the public booking page.",
          )}
        />
        <SettingsPanel>
          <SettingRow
            title={t("Page template")}
            description={t(
              "Three visual foundations for the same booking workflow.",
            )}
            stacked
          >
            <div
              className="grid gap-3 md:grid-cols-3"
              role="radiogroup"
              aria-label={t("Page template")}
            >
              {(["classic", "minimal", "bold"] as const).map((template) => {
                const selected = config.template === template;
                const meta = TEMPLATE_META[template];
                return (
                  <button
                    key={template}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onClick={() => patch({ template })}
                    className={cn(
                      "space-y-3 rounded-lg border p-3 text-left transition-colors",
                      selected
                        ? "border-primary ring-1 ring-primary"
                        : "border-border hover:border-border-strong",
                    )}
                  >
                    <TemplatePreview
                      template={template}
                      accent={config.accentColor}
                    />
                    <span className="flex items-start gap-3 px-1 pb-1">
                      <span
                        className={cn(
                          "mt-0.5 h-4 w-4 shrink-0 rounded-full border",
                          selected
                            ? "border-4 border-primary"
                            : "border-border-strong",
                        )}
                      />
                      <span>
                        <span className="block text-sm font-semibold">
                          {t(meta.title)}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {t(meta.description)}
                        </span>
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          </SettingRow>
          <SettingRow
            title={t("Accent color")}
            description={t(
              "Used for selections, buttons and progress emphasis.",
            )}
          >
            <div className="flex items-center gap-2">
              <Input
                type="color"
                value={config.accentColor}
                onChange={(event) => patch({ accentColor: event.target.value })}
                className="h-10 w-14 p-1"
                aria-label={t("Accent color")}
              />
              <Input
                value={config.accentColor}
                onChange={(event) => {
                  if (/^#[0-9a-fA-F]{6}$/.test(event.target.value)) {
                    patch({ accentColor: event.target.value });
                  }
                }}
                className="w-28 font-mono"
                aria-label={t("Accent color hex value")}
              />
            </div>
          </SettingRow>
          <SettingRow
            title={t("Corner roundness")}
            description={t(
              "Controls the roundness of buttons, fields and cards.",
            )}
          >
            <Select
              value={config.radius}
              onValueChange={(radius) =>
                patch({ radius: radius as BookingConfig["radius"] })
              }
            >
              <SelectTrigger className="w-full sm:w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="sharp">{t("Sharp")}</SelectItem>
                <SelectItem value="small">{t("Small")}</SelectItem>
                <SelectItem value="large">{t("Large")}</SelectItem>
                <SelectItem value="round">{t("Round")}</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>
        </SettingsPanel>
      </section>

      <section className="space-y-3">
        <SectionHeader
          title={t("Booking policies")}
          description={t(
            "Control when appointments can start and how customers can manage them.",
          )}
        />
        <SettingsPanel>
          <SettingRow
            title={t("Customer self-management")}
            description={t(
              "Customers can reschedule or cancel from their private link.",
            )}
          >
            <Switch
              checked={config.customerSelfManage}
              onCheckedChange={(customerSelfManage) =>
                patch({ customerSelfManage })
              }
              aria-label={t("Customer self-management")}
            />
          </SettingRow>
          <SettingRow
            title={t("Booking window")}
            description={t(
              "Set the minimum notice, change deadline and how far ahead customers can book.",
            )}
            stacked
          >
            <div className="grid gap-3 sm:grid-cols-3">
              <Field>
                <FieldLabel htmlFor="bk-lead">
                  {t("Minimum notice (hours)")}
                </FieldLabel>
                <Input
                  id="bk-lead"
                  type="number"
                  min={0}
                  max={168}
                  value={config.leadHours}
                  onChange={(event) =>
                    patch({ leadHours: Number(event.target.value) || 0 })
                  }
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="bk-cancel">
                  {t("Change notice (hours)")}
                </FieldLabel>
                <Input
                  id="bk-cancel"
                  type="number"
                  min={0}
                  max={720}
                  disabled={!config.customerSelfManage}
                  value={config.cancelNoticeHours}
                  onChange={(event) =>
                    patch({
                      cancelNoticeHours: Number(event.target.value) || 0,
                    })
                  }
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="bk-horizon">
                  {t("Booking horizon (days)")}
                </FieldLabel>
                <Input
                  id="bk-horizon"
                  type="number"
                  min={1}
                  max={90}
                  value={config.horizonDays}
                  onChange={(event) =>
                    patch({ horizonDays: Number(event.target.value) || 21 })
                  }
                />
              </Field>
            </div>
          </SettingRow>
        </SettingsPanel>
      </section>

      <section className="space-y-3">
        <SectionHeader
          title={t("Appointment start times")}
          description={t(
            "Define how available start times are generated inside each staff member's working hours.",
          )}
        />
        <SettingsPanel>
          <SettingRow
            title={t("Start-time grid")}
            description={t(
              "Choose the interval and whether the grid follows the clock or starts with the staff member's shift.",
            )}
            stacked
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="bk-slot">
                  {t("Slot length (min)")}
                </FieldLabel>
                <Input
                  id="bk-slot"
                  type="number"
                  min={5}
                  max={240}
                  step={5}
                  value={config.slotMinutes}
                  onChange={(event) =>
                    patch({ slotMinutes: Number(event.target.value) || 30 })
                  }
                />
              </Field>
              <Field>
                <FieldLabel>{t("Slot grid anchor")}</FieldLabel>
                <Select
                  value={config.anchorMode}
                  onValueChange={(anchorMode) =>
                    patch({
                      anchorMode: anchorMode as BookingConfig["anchorMode"],
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="clock">{t("Clock")}</SelectItem>
                    <SelectItem value="open">
                      {t("Staff shift start")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
          </SettingRow>
          <SettingRow
            title={t("Spacing between appointments")}
            description={t(
              "Keep preparation time around bookings and decide whether appointments may start immediately after one another.",
            )}
            stacked
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="bk-buffer">
                  {t("Buffer between bookings (min)")}
                </FieldLabel>
                <Input
                  id="bk-buffer"
                  type="number"
                  min={0}
                  max={120}
                  step={5}
                  value={config.bufferMinutes}
                  onChange={(event) =>
                    patch({ bufferMinutes: Number(event.target.value) || 0 })
                  }
                />
              </Field>
              <Field>
                <FieldLabel>{t("Back-to-back bookings")}</FieldLabel>
                <Select
                  value={config.backToBack}
                  onValueChange={(backToBack) =>
                    patch({
                      backToBack: backToBack as BookingConfig["backToBack"],
                    })
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="off">{t("Avoid")}</SelectItem>
                    <SelectItem value="on">{t("Allow")}</SelectItem>
                    <SelectItem value="only">
                      {t("Only back-to-back")}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>
          </SettingRow>
          <SettingRow
            title={t("Service duration")}
            description={t(
              "Use each service's exact duration or round it up to the next slot interval.",
            )}
          >
            <Select
              value={config.durationMode}
              onValueChange={(durationMode) =>
                patch({
                  durationMode: durationMode as BookingConfig["durationMode"],
                })
              }
            >
              <SelectTrigger className="w-full sm:w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="exact">{t("Exact duration")}</SelectItem>
                <SelectItem value="round">{t("Round up to slot")}</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>
        </SettingsPanel>
      </section>

      <section className="space-y-3">
        <SectionHeader
          title={t("Public page layout")}
          description={t(
            "Choose the customer booking flow that best fits your service list.",
          )}
        />
        <div
          className="grid gap-3 md:grid-cols-2"
          role="radiogroup"
          aria-label={t("Public page layout")}
        >
          {(["standard", "compact"] as const).map((layout) => {
            const selected = config.layout === layout;
            return (
              <button
                key={layout}
                type="button"
                role="radio"
                aria-checked={selected}
                onClick={() => patch({ layout })}
                className={cn(
                  "space-y-3 rounded-lg border bg-card p-3 text-left transition-colors",
                  selected
                    ? "border-primary ring-1 ring-primary"
                    : "border-border hover:border-border-strong",
                )}
              >
                <LayoutPreview layout={layout} />
                <span className="flex items-start gap-3 px-1 pb-1">
                  <span
                    className={cn(
                      "mt-0.5 h-4 w-4 shrink-0 rounded-full border",
                      selected
                        ? "border-4 border-primary"
                        : "border-border-strong",
                    )}
                  />
                  <span>
                    <span className="block text-sm font-semibold">
                      {layout === "standard" ? t("Standard") : t("Compact")}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {layout === "standard"
                        ? t("Step-by-step flow with a booking summary.")
                        : t(
                            "A denser flow that keeps the booking on one screen.",
                          )}
                    </span>
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <SectionHeader
          title={t("Locale and language")}
          description={t(
            "Set the public page's language order, currency and scheduling timezone.",
          )}
        />
        <SettingsPanel>
          <SettingRow
            title={t("Page languages")}
            description={t(
              "Choose the languages customers can use. The first is the default.",
            )}
            stacked
          >
            <div className="flex flex-wrap gap-2">
              {(["el", "en"] as const).map((language) => {
                const selected = config.languages.includes(language);
                return (
                  <Button
                    key={language}
                    type="button"
                    variant={selected ? "default" : "outline"}
                    onClick={() => {
                      if (selected && config.languages.length === 1) return;
                      const languages = selected
                        ? config.languages.filter((value) => value !== language)
                        : [...config.languages, language];
                      patch({
                        languages,
                        defaultLanguage: languages.includes(
                          config.defaultLanguage,
                        )
                          ? config.defaultLanguage
                          : languages[0],
                      });
                    }}
                  >
                    {language === "el" ? "Ελληνικά" : "English"}
                  </Button>
                );
              })}
            </div>
          </SettingRow>
          <SettingRow
            title={t("Default language")}
            description={t(
              "The language customers see when they first open the page.",
            )}
          >
            <Select
              value={config.defaultLanguage}
              onValueChange={(defaultLanguage) =>
                patch({ defaultLanguage: defaultLanguage as "el" | "en" })
              }
            >
              <SelectTrigger className="w-full sm:w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {config.languages.includes("el") ? (
                  <SelectItem value="el">Ελληνικά</SelectItem>
                ) : null}
                {config.languages.includes("en") ? (
                  <SelectItem value="en">English</SelectItem>
                ) : null}
              </SelectContent>
            </Select>
          </SettingRow>
          <SettingRow
            title={t("Currency")}
            description={t("Used for topic prices and the booking summary.")}
          >
            <Select
              value={config.currency}
              onValueChange={(currency) => patch({ currency })}
            >
              <SelectTrigger className="w-full sm:w-56">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="EUR">EUR · €</SelectItem>
                <SelectItem value="USD">USD · $</SelectItem>
                <SelectItem value="GBP">GBP · £</SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>
          <SettingRow
            title={t("Timezone")}
            description={t(
              "Controls how public availability dates and times are interpreted.",
            )}
          >
            <Select
              value={config.timezone}
              onValueChange={(timezone) => patch({ timezone })}
            >
              <SelectTrigger className="w-full sm:w-72">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Europe/Athens">Europe/Athens</SelectItem>
                <SelectItem value="Europe/London">Europe/London</SelectItem>
                <SelectItem value="Europe/Berlin">Europe/Berlin</SelectItem>
                <SelectItem value="America/New_York">
                  America/New_York
                </SelectItem>
              </SelectContent>
            </Select>
          </SettingRow>
        </SettingsPanel>
      </section>

      <div className="flex justify-end border-t border-border pt-4">
        <Button type="button" onClick={() => void onSave()} disabled={saving}>
          {saving ? t("Saving...") : t("Save booking settings")}
        </Button>
      </div>
    </div>
  );
}
