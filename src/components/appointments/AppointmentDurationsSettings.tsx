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
import { APPOINTMENT_MINUTES, appointmentMinutes, DEFAULT_APPOINTMENT_MINUTES, isBookableTopic } from "@/shared/schedule";

type Props = { services: StoreCatalogItem[] };

/** Each appointment topic's default duration; a staff member's own duration takes precedence. */
export function AppointmentDurationsSettings({ services }: Props) {
  const eligible = services.filter(isBookableTopic);
  const [draft, setDraft] = useState<Record<string, { duration: number }>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setDraft(
      Object.fromEntries(
        eligible.map((service) => [
          service.id,
          { duration: service.appointmentDurationMinutes ?? DEFAULT_APPOINTMENT_MINUTES },
        ]),
      ),
    );
  }, [services]);

  const changed = eligible.some(
    (service) => (draft[service.id]?.duration ?? DEFAULT_APPOINTMENT_MINUTES) !== (service.appointmentDurationMinutes ?? DEFAULT_APPOINTMENT_MINUTES),
  );

  const save = async () => {
    setSaving(true);
    try {
      await Promise.all(
        eligible.map((service) =>
          updateCatalogItem(service, {
            appointmentDurationMinutes: appointmentMinutes(draft[service.id]?.duration) ?? APPOINTMENT_MINUTES.min,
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
            const value = draft[service.id] ?? { duration: DEFAULT_APPOINTMENT_MINUTES };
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
                          duration: Number(event.target.value) || DEFAULT_APPOINTMENT_MINUTES,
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
