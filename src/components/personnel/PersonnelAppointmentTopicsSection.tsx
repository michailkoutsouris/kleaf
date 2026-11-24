import { useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { ChevronDown, Save } from "@/components/ui/phosphor-icons";
import { SectionHeader } from "@/components/ui/section-header";
import { useToast } from "@/hooks/use-toast";
import { getLanguage, t } from "@/lib/i18n";
import {
  updatePersonnel,
  type Personnel,
  type PersonnelAppointmentTopicOverrides,
  type StoreCatalogItem,
} from "@/lib/storage";
import { cn } from "@/lib/utils";

type Props = {
  personnel: Personnel[];
  topics: StoreCatalogItem[];
  canEdit: boolean;
};

const topicPrice = (topic: StoreCatalogItem) =>
  Number.isFinite(topic.defaultPrice) ? topic.defaultPrice : 0;

export function PersonnelAppointmentTopicsSection({
  personnel,
  topics,
  canEdit,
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
  const currency = new Intl.NumberFormat(
    getLanguage() === "el" ? "el-GR" : "en-GB",
    { style: "currency", currency: "EUR" },
  );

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
          "This staff member's topics, prices and durations now update public booking availability.",
        ),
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
    <section className="space-y-4 section-change">
      <SectionHeader
        title={t("Staff appointment topics")}
        description={t(
          "Choose what each staff member can perform and override the catalog price or duration when their work differs from the default.",
        )}
      />

      <div className="korvin-staff-schedule-table">
        {activePersonnel.map((person) => {
          const open = person.id === expandedId;
          const assigned = person.bookableServiceIds?.length
            ? person.bookableServiceIds.length
            : availableTopics.length;
          return (
            <div key={person.id} className="korvin-staff-schedule-row">
              <button
                type="button"
                className="korvin-staff-schedule-head"
                aria-expanded={open}
                onClick={() => togglePerson(person)}
              >
                <span
                  className="korvin-staff-schedule-color"
                  style={{ backgroundColor: person.calendarColor || "#3b82f6" }}
                  aria-hidden="true"
                />
                <span className="min-w-0 text-left">
                  <strong>{person.preferredName || person.fullName}</strong>
                  <small>{person.department || person.officialTitleLabelEn}</small>
                </span>
                <span className="korvin-staff-schedule-summary">
                  {t("{{count}} topics").replace("{{count}}", String(assigned))}
                </span>
                <ChevronDown
                  className={cn("h-4 w-4 transition-transform", open && "rotate-180")}
                />
              </button>

              {open ? (
                <div className="korvin-staff-schedule-editor space-y-3">
                  {availableTopics.length === 0 ? (
                    <p className="rounded-md border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">
                      {t("Enable an appointment topic first.")}
                    </p>
                  ) : (
                    <div className="overflow-hidden rounded-lg border border-border bg-card">
                      <div className="hidden grid-cols-[minmax(0,1fr)_9rem_9rem] gap-3 border-b border-border bg-secondary/30 px-4 py-2 text-xs font-medium text-muted-foreground md:grid">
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
                            className="grid gap-3 border-b border-border px-4 py-3 last:border-b-0 md:grid-cols-[minmax(0,1fr)_9rem_9rem] md:items-center"
                          >
                            <label className="flex min-w-0 items-start gap-3">
                              <Checkbox
                                className="mt-0.5"
                                checked={selected}
                                disabled={!canEdit}
                                onCheckedChange={(checked) =>
                                  setSelectedIds((current) =>
                                    checked === true
                                      ? [...new Set([...current, topic.id])]
                                      : current.filter((id) => id !== topic.id),
                                  )
                                }
                              />
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-medium">
                                  {topic.customName}
                                </span>
                                <span className="block truncate text-xs text-muted-foreground">
                                  {topic.categoryLabel} · {currency.format(topicPrice(topic))} · {topic.appointmentDurationMinutes ?? 30} {t("minutes")}
                                </span>
                              </span>
                            </label>
                            <Input
                              type="number"
                              min={0}
                              step={0.01}
                              disabled={!canEdit || !selected}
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
                              disabled={!canEdit || !selected}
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
                  {canEdit ? (
                    <Button
                      type="button"
                      className="w-full"
                      disabled={saving || availableTopics.length === 0}
                      onClick={() => void save()}
                    >
                      <Save />
                      {saving ? t("Saving...") : t("Save appointment topics")}
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
