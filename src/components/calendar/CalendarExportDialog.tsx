import { useEffect, useMemo, useState } from "react";

import { sourceTitle } from "@/components/calendar/calendar-shared";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogClose } from "@/components/ui/dialog";
import { FieldSection, FieldToggle } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { Download, X } from "@/components/ui/phosphor-icons";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import type {
  CalendarEventRecord,
  CalendarSourceId,
  CalendarSourceRecord,
} from "@/lib/calendar-events";
import { downloadCalendarExport } from "@/lib/calendar-export";
import { formatNumber } from "@/lib/formats";
import { t } from "@/lib/i18n";

/** Which calendars go into the calendar file (.ics), and whether each gets its own file. */
export function CalendarExportDialog({
  open,
  calendars,
  events,
  selectedCalendarIds,
  onClose,
}: {
  open: boolean;
  calendars: CalendarSourceRecord[];
  events: CalendarEventRecord[];
  selectedCalendarIds: Set<CalendarSourceId>;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const [exportIds, setExportIds] = useState<CalendarSourceId[]>([]);
  const [separateFiles, setSeparateFiles] = useState(true);

  useEffect(() => {
    if (open) {
      setExportIds(
        calendars
          .filter((calendar) => selectedCalendarIds.has(calendar.id))
          .map((calendar) => calendar.id),
      );
      setSeparateFiles(true);
    }
  }, [calendars, open, selectedCalendarIds]);

  const exportIdSet = useMemo(() => new Set(exportIds), [exportIds]);
  const allSelected = calendars.length > 0 && exportIds.length === calendars.length;

  const toggleExportId = (id: CalendarSourceId) => {
    setExportIds((current) =>
      current.includes(id)
        ? current.filter((entry) => entry !== id)
        : [...current, id],
    );
  };

  const handleExport = () => {
    const count = downloadCalendarExport({
      calendars,
      events,
      selectedCalendarIds: exportIdSet,
      separateFiles,
    });
    if (count === 0) {
      toast({
        title: t("Couldn't export"),
        description: t("Select at least one calendar to export."),
        variant: "destructive",
      });
      return;
    }
    toast({
      title: t("Calendar export ready"),
      description: t("Your calendar export is ready to download."),
    });
    onClose();
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <FormDialogShell title={t("Export Calendar")} contentClassName="sm:max-w-2xl">
        <div>
          <FieldSection title={t("Calendars")} description={t("Choose calendars to export.")}>
            <div className="flex justify-end">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setExportIds(allSelected ? [] : calendars.map((calendar) => calendar.id))}
              >
                {allSelected ? t("Clear") : t("Select All")}
              </Button>
            </div>
            <ul className="divide-y divide-border overflow-hidden rounded-md border border-border">
              {calendars.map((calendar) => {
                const count = events.filter((event) => event.calendarId === calendar.id).length;
                return (
                  <li key={calendar.id}>
                    <label className="flex min-h-[var(--control-h)] cursor-pointer items-center gap-3 px-3 py-1.5 text-[0.8125rem] hover:bg-secondary/50">
                      <Checkbox
                        checked={exportIdSet.has(calendar.id)}
                        onCheckedChange={() => toggleExportId(calendar.id)}
                        aria-label={sourceTitle(calendar)}
                      />
                      <span
                        aria-hidden="true"
                        className="size-2 shrink-0 rounded-full"
                        style={{ backgroundColor: calendar.color }}
                      />
                      <span className="min-w-0 flex-1 truncate font-medium">{sourceTitle(calendar)}</span>
                      <span className="font-mono text-xs tabular-nums text-muted-foreground">
                        {formatNumber(count)}
                      </span>
                    </label>
                  </li>
                );
              })}
            </ul>
          </FieldSection>
          <FieldSection title={t("Files")}>
            <FieldToggle
              label={t("Separate files")}
              description={t("One calendar file per calendar.")}
              htmlFor="calendar-export-separate"
            >
              <Switch
                id="calendar-export-separate"
                checked={separateFiles}
                onCheckedChange={setSeparateFiles}
              />
            </FieldToggle>
          </FieldSection>
        </div>

        <FormDialogFooter>
          <DialogClose asChild>
            <Button type="button" variant="outline">
              <X />
              {t("Cancel")}
            </Button>
          </DialogClose>
          <Button type="button" onClick={handleExport}>
            <Download />
            {t("Export")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
}
