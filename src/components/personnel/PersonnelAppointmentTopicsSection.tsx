import { useMemo, useState } from "react";

import { DEFAULT_STAFF_COLOR } from "@/components/calendar/calendar-shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { FloppyDiskIcon, TagIcon } from "@/components/ui/phosphor-icons";
import { DisclosureChevron } from "@/components/ui/collapsible";
import { SectionHeader } from "@/components/ui/section-header";
import { SettingsEmptyState } from "@/components/ui/settings-panel";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import {
  updatePersonnel,
  type Personnel,
  type PersonnelAppointmentTopicOverrides,
  type StoreCatalogItem,
} from "@/lib/storage";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";

type Props = {
  personnel: Personnel[];
  topics: StoreCatalogItem[];
};

const topicPrice = (topic: StoreCatalogItem) =>
  Number.isFinite(topic.defaultPrice) ? topic.defaultPrice : 0;

export function PersonnelAppointmentTopicsSection({
  personnel,
  topics,
}: Props) {
  const { toast } = useToast();
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [overrides, setOverrides] =
    useState<PersonnelAppointmentTopicOverrides>({});
  const [saving, setSaving] = useState(false);

  const activePersonnel = useMemo(
    () => personnel.filter((person) => person.employmentStatus === "active"),
    [personnel],
  );
  const availableTopics = useMemo(
    () =>
      topics.filter(
        (topic) =>
          topic.isActive !== false && topic.isPotentialSale !== false,
      ),
    [topics],
  );
  const editing = activePersonnel.find((person) => person.id === expandedId);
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
                : Math.max(5, Math.min(1440, Math.trunc(value.durationMinutes))),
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

      {activePersonnel.length === 0 ? (
        <SettingsEmptyState icon={TagIcon}>
          {t("Add an active staff member to configure appointment availability.")}
        </SettingsEmptyState>
      ) : (
        <div className="kleaf-staff-schedule-table">
          {activePersonnel.map((person) => {
            const open = person.id === expandedId;
            const assigned = person.bookableServiceIds?.length
              ? person.bookableServiceIds.length
              : availableTopics.length;
            return (
              <div key={person.id} className="kleaf-staff-schedule-row">
                <button
                  type="button"
                  className="kleaf-staff-schedule-head"
                  aria-expanded={open}
                  onClick={() => togglePerson(person)}
                >
                  <span
                    className="kleaf-schedule-dot"
                    style={{ "--staff-color": person.calendarColor || DEFAULT_STAFF_COLOR } as React.CSSProperties}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 text-left">
                    <strong>{person.preferredName || person.fullName}</strong>
                    <small>{person.department || person.officialTitleLabelEn}</small>
                  </span>
                  <span className="kleaf-staff-schedule-summary">
                    {t("{{count}} topics").replace("{{count}}", String(assigned))}
                  </span>
                  <DisclosureChevron open={open} />
                </button>

                {open ? (
                  <div className="kleaf-staff-schedule-editor">
                    {availableTopics.length === 0 ? (
                      <p className="text-control text-muted-foreground">
                        {t("Enable an appointment topic first.")}
                      </p>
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
                              <label className="flex min-w-0 cursor-pointer items-center gap-3">
                                <Checkbox
                                  checked={selected}
                                  onCheckedChange={(checked) =>
                                    setSelectedIds((current) =>
                                      checked === true
                                        ? [...new Set([...current, topic.id])]
                                        : current.filter((id) => id !== topic.id),
                                    )
                                  }
                                />
                                <span className="min-w-0 truncate text-control">
                                  <span className="font-medium">{topic.customName}</span>
                                  <span className="text-muted-foreground">
                                    {" "}· {formatAmount(topicPrice(topic))} · {topic.appointmentDurationMinutes ?? 30} {t("minutes")}
                                  </span>
                                </span>
                              </label>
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
                              <Input
                                type="number"
                                min={5}
                                max={1440}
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
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
