import { useMemo, useState } from "react";

import { EmptyLine } from "@/components/ui/state";
import { Button } from "@/components/ui/button";
import { NumberInput } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { FloppyDiskIcon } from "@/components/ui/phosphor-icons";
import { StaffRows } from "@/components/appointments/StaffRows";
import { SectionHeader } from "@/components/ui/section-header";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { updatePersonnel, type Personnel, type PersonnelAppointmentTopicOverrides } from "@/lib/personnel-storage";
import type { StoreCatalogItem } from "@/lib/catalog-storage";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { CheckboxRow, toggleId } from "@/components/ui/list";
import { APPOINTMENT_MINUTES } from "@/shared/schedule";

type Props = {
  personnel: Personnel[];
  topics: StoreCatalogItem[];
};

const topicPrice = (topic: StoreCatalogItem) =>
  Number.isFinite(topic.defaultPrice) ? topic.defaultPrice : 0;

export function StaffAppointmentTopicsSection({
  personnel,
  topics,
}: Props) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [overrides, setOverrides] =
    useState<PersonnelAppointmentTopicOverrides>({});
  const [saving, setSaving] = useState(false);

  const availableTopics = useMemo(
    () =>
      topics.filter(
        (topic) =>
          topic.isActive !== false && topic.isAppointmentTopic !== false,
      ),
    [topics],
  );
  const editing = personnel.find((person) => person.id === expandedId);
  const { formatAmount } = useOrganizationCurrency();

  const togglePerson = (person: Personnel) => {
    if (expandedId === person.id) {
      setExpandedId(null);
      return;
    }
    setExpandedId(person.id);
    setSelectedIds(
      person.bookableServiceIds?.length
        ? person.bookableServiceIds
        : availableTopics.map((topic) => topic.id),
    );
    setOverrides(person.bookableServiceOverrides ?? {});
  };

  const patchOverride = (
    topicId: string,
    key: "durationMinutes" | "price",
    raw: string,
  ) => {
    setOverrides((current) => ({
      ...current,
      [topicId]: {
        ...current[topicId],
        [key]: raw === "" ? null : Number(raw),
      },
    }));
  };

  const save = async () => {
    if (!editing) return;
    const selected = new Set(selectedIds);
    const nextOverrides = Object.fromEntries(
      Object.entries(overrides)
        .filter(([topicId]) => selected.has(topicId))
        .map(([topicId, value]) => [
          topicId,
          {
            durationMinutes:
              value.durationMinutes == null
                ? null
                : Math.max(APPOINTMENT_MINUTES.min, Math.min(APPOINTMENT_MINUTES.max, Math.trunc(value.durationMinutes))),
            price:
              value.price == null ? null : Math.max(0, Number(value.price)),
          },
        ]),
    );

    setSaving(true);
    try {
      await updatePersonnel(editing.id, {
        bookableServiceIds: selectedIds,
        bookableServiceOverrides: nextOverrides,
      });
      toast({
        title: t("Appointment topics saved"),
        description: t(
          "This staff member's topics, prices and durations now apply to the schedule.",
        ),
        actions: [toastLinks.personnel()],
      });
      setExpandedId(null);
    } catch (error) {
      toast({
        title: t("Couldn't save appointment topics"),
        description: error instanceof Error ? error.message : String(error),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-4">
      <SectionHeader
        className="pt-1"
        description={t(
          "Choose what each staff member can perform and override the catalog price or duration when their work differs from the default.",
        )}
      />

      <StaffRows
        personnel={personnel}
        openId={expandedId}
        onToggle={togglePerson}
        summary={(person) => {
          const count = person.bookableServiceIds?.length ? person.bookableServiceIds.length : availableTopics.length;
          return count === 1 ? t("1 topic") : t("{{count}} topics", { count });
        }}
        editor={() => (
          <>
            {availableTopics.length === 0 ? (
              <EmptyLine>
                {t("Enable an appointment topic first.")}
              </EmptyLine>
            ) : (
              <div>
                <div className="grid-cols-[minmax(0,1fr)_9rem_9rem] gap-3 pb-1 text-xs font-medium text-muted-foreground grid">
                  <span>{t("Appointment topic")}</span>
                  <span>{t("Staff price")}</span>
                  <span>{t("Staff duration")}</span>
                </div>
                {availableTopics.map((topic) => {
                  const selected = selectedIds.includes(topic.id);
                  const override = overrides[topic.id] ?? {};
                  return (
                    <div
                      key={topic.id}
                      className="grid gap-3 border-t border-border py-1.5 grid-cols-[minmax(0,1fr)_9rem_9rem] items-center"
                    >
                      <CheckboxRow
                        checked={selected}
                        onCheckedChange={(checked) => setSelectedIds((current) => toggleId(current, topic.id, checked))}
                      >
                        <span className="font-medium">{topic.customName}</span>
                        <span className="text-muted-foreground">
                          {" "}· {formatAmount(topicPrice(topic))} · {topic.appointmentDurationMinutes === 1 ? t("1 minute") : t("{{count}} minutes", { count: topic.appointmentDurationMinutes ?? 30 })}
                        </span>
                      </CheckboxRow>
                      <MoneyInput
                        min={0}
                        step={0.01}
                        disabled={!selected}
                        value={override.price ?? ""}
                        placeholder={String(topicPrice(topic))}
                        aria-label={`${topic.customName} ${t("Staff price")}`}
                        onChange={(event) =>
                          patchOverride(topic.id, "price", event.target.value)
                        }
                      />
                      <NumberInput
                        min={APPOINTMENT_MINUTES.min}
                        max={APPOINTMENT_MINUTES.max}
                        step={5}
                        disabled={!selected}
                        value={override.durationMinutes ?? ""}
                        placeholder={String(topic.appointmentDurationMinutes ?? 30)}
                        aria-label={`${topic.customName} ${t("Staff duration")}`}
                        onChange={(event) =>
                          patchOverride(
                            topic.id,
                            "durationMinutes",
                            event.target.value,
                          )
                        }
                      />
                    </div>
                  );
                })}
              </div>
            )}
            <div className="flex justify-end">
              <Button
                type="button"
                loading={saving} loadingLabel={t("Saving…")}
                disabled={availableTopics.length === 0}
                onClick={() => void save()}
              >
                <FloppyDiskIcon />
                {t("Save appointment topics")}
              </Button>
            </div>
          </>
        )}
      />
    </section>
  );
}
