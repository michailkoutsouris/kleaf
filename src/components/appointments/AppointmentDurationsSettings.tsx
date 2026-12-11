import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { NumberInput } from "@/components/ui/input";
import { CalendarDotsIcon, FloppyDiskIcon } from "@/components/ui/phosphor-icons";
import {
  SettingsEmptyState,
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from "@/components/ui/settings-panel";
import { toast } from "@/lib/toast";
import { t } from "@/lib/i18n";
import { updateCatalogItem, type StoreCatalogItem } from "@/lib/catalog-storage";
import { APPOINTMENT_MINUTES, DEFAULT_APPOINTMENT_MINUTES } from "@/shared/schedule";

type Props = { services: StoreCatalogItem[] };

/** Each appointment topic's default duration; a staff member's own duration takes precedence. */
export function AppointmentDurationsSettings({ services }: Props) {
  const eligible = services.filter(
    (service) =>
      service.isActive !== false && service.isAppointmentTopic !== false,
  );
  const [draft, setDraft] = useState<Record<string, { duration: number }>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(
      Object.fromEntries(
        eligible.map((service) => [
          service.id,
          { duration: service.appointmentDurationMinutes ?? 30 },
        ]),
      ),
    );
  }, [services]);

  const changed = eligible.some(
    (service) => (draft[service.id]?.duration ?? 30) !== (service.appointmentDurationMinutes ?? 30),
  );

  const save = async () => {
    setSaving(true);
    try {
      await Promise.all(
        eligible.map((service) =>
          updateCatalogItem(service.id, {
            appointmentDurationMinutes: Math.max(
              APPOINTMENT_MINUTES.min,
              Math.min(APPOINTMENT_MINUTES.max, draft[service.id]?.duration ?? DEFAULT_APPOINTMENT_MINUTES),
            ),
          }),
        ),
      );
      toast({
        title: t("Appointment durations saved"),
        description: t("Appointment topic durations were updated."),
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
    <SettingsSection
      title={t("Appointment durations")}
      description={t("Appointment topics come from Products & Services. Set their default duration here; staff overrides take precedence.")}
      actions={
        eligible.length > 0 ? (
          <Button type="button" onClick={() => void save()} loading={saving} loadingLabel={t("Saving…")} disabled={!changed}>
            <FloppyDiskIcon />
            {t("Save durations")}
          </Button>
        ) : null
      }
    >
      {eligible.length === 0 ? (
        <SettingsEmptyState icon={CalendarDotsIcon}>
          {t("Enable an active appointment topic first.")}
        </SettingsEmptyState>
      ) : (
        <SettingsPanel>
          {eligible.map((service) => {
            const value = draft[service.id] ?? { duration: 30 };
            return (
              <SettingsRow
                key={service.id}
                title={service.customName}
                description={service.categoryLabel}
                className="py-2.5"
              >
                <div className="flex items-center gap-2 text-control text-muted-foreground">
                  <NumberInput
                    min={APPOINTMENT_MINUTES.min}
                    max={APPOINTMENT_MINUTES.max}
                    step={5}
                    value={value.duration}
                    className="w-24 text-right tabular-nums"
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        [service.id]: {
                          ...value,
                          duration: Number(event.target.value) || 30,
                        },
                      }))
                    }
                    aria-label={t("Duration of {{name}} in minutes", { name: service.customName })}
                  />
                  {t("minutes")}
                </div>
              </SettingsRow>
            );
          })}
        </SettingsPanel>
      )}
    </SettingsSection>
  );
}
