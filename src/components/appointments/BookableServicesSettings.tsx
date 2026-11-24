import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SectionHeader } from "@/components/ui/section-header";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { updateCatalogItem, type StoreCatalogItem } from "@/lib/storage";

type Props = { services: StoreCatalogItem[]; canEdit: boolean };

export function BookableServicesSettings({ services, canEdit }: Props) {
  const { toast } = useToast();
  const eligible = services.filter(
    (service) =>
      service.isActive !== false && service.isPotentialSale !== false,
  );
  const [draft, setDraft] = useState<Record<string, { enabled: boolean; duration: number }>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(
      Object.fromEntries(
        eligible.map((service) => [
          service.id,
          {
            enabled: service.bookableOnline === true,
            duration: service.appointmentDurationMinutes ?? 30,
          },
        ]),
      ),
    );
  }, [services]);

  const save = async () => {
    setSaving(true);
    try {
      await Promise.all(
        eligible.map((service) =>
          updateCatalogItem(service.id, {
            bookableOnline: draft[service.id]?.enabled ?? false,
            appointmentDurationMinutes: Math.max(
              5,
              Math.min(1440, draft[service.id]?.duration ?? 30),
            ),
          }),
        ),
      );
      toast({
        title: t("Bookable services saved"),
        description: t("Durations and public booking visibility were updated."),
      });
    } catch (error) {
      toast({
        title: t("Couldn't save services"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-3">
      <SectionHeader
        title={t("Bookable appointment topics")}
        description={t("Appointment topics come from Products & Services. Set their default duration and public visibility here; staff overrides take precedence.")}
      />
      <div className="overflow-hidden rounded-lg border border-border bg-card">
        {eligible.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted-foreground">
            {t("Enable an active appointment topic first.")}
          </p>
        ) : (
          eligible.map((service) => {
            const value = draft[service.id] ?? { enabled: false, duration: 30 };
            return (
              <div key={service.id} className="grid items-center gap-3 border-b border-border px-4 py-3 last:border-b-0 sm:grid-cols-[minmax(0,1fr)_10rem_auto] sm:px-5">
                <div className="min-w-0">
                  <p className="truncate font-medium">{service.customName}</p>
                  <p className="text-xs text-muted-foreground">{service.categoryLabel}</p>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <Input
                    type="number"
                    min={5}
                    max={1440}
                    step={5}
                    value={value.duration}
                    disabled={!canEdit}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        [service.id]: {
                          ...value,
                          duration: Number(event.target.value) || 30,
                        },
                      }))
                    }
                    aria-label={`${service.customName} ${t("duration in minutes")}`}
                  />
                  <span className="text-muted-foreground">{t("minutes")}</span>
                </label>
                <Switch
                  checked={value.enabled}
                  disabled={!canEdit}
                  onCheckedChange={(enabled) =>
                    setDraft((current) => ({
                      ...current,
                      [service.id]: { ...value, enabled },
                    }))
                  }
                  aria-label={`${service.customName} ${t("Bookable online")}`}
                />
              </div>
            );
          })
        )}
      </div>
      {canEdit && eligible.length > 0 ? (
        <div className="flex justify-end">
          <Button onClick={() => void save()} disabled={saving}>
            {saving ? t("Saving...") : t("Save bookable services")}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
