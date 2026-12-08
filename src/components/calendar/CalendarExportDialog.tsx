import { useMemo, useState, useId } from "react";

import { sourceTitle } from "@/components/calendar/calendar-shared";
import { ColorDot } from "@/components/ui/color-dot";
import { Button } from "@/components/ui/button";
import { DialogClose } from "@/components/ui/dialog";
import { FieldSection, FieldToggle, useFormFill } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { DownloadIcon, XIcon } from "@/components/ui/phosphor-icons";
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
import { InsetList, CheckboxRow } from "@/components/ui/list";
import { Figure } from "@/components/ui/figure";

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
  const uid = useId();
  const { toast } = useToast();
  const [exportIds, setExportIds] = useState<CalendarSourceId[]>([]);
  const [separateFiles, setSeparateFiles] = useState(true);

  useFormFill(open, [calendars, selectedCalendarIds], () => {
    setExportIds(
      calendars
        .filter((calendar) => selectedCalendarIds.has(calendar.id))
        .map((calendar) => calendar.id),
    );
    setSeparateFiles(true);
  });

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
    <FormDialogShell open={open} onClose={onClose} title={t("Export Calendar")} size="2xl">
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
          <InsetList>
            {calendars.map((calendar) => {
              const count = events.filter((event) => event.calendarId === calendar.id).length;
              return (
                <CheckboxRow
                  key={calendar.id}
                  row
                  checked={exportIdSet.has(calendar.id)}
                  onCheckedChange={() => toggleExportId(calendar.id)}
                  leading={<ColorDot color={calendar.color} />}
                  trailing={
                    <Figure className="text-xs text-muted-foreground">{formatNumber(count)}</Figure>
                  }
                >
                  {sourceTitle(calendar)}
                </CheckboxRow>
              );
            })}
          </InsetList>
        </FieldSection>
        <FieldSection title={t("Files")}>
          <FieldToggle
            label={t("Separate files")}
            description={t("One calendar file per calendar.")}
            htmlFor={`${uid}-calendar-export-separate`}
          >
            <Switch
              id={`${uid}-calendar-export-separate`}
              checked={separateFiles}
              onCheckedChange={setSeparateFiles}
            />
          </FieldToggle>
        </FieldSection>
      </div>

      <FormDialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            <XIcon />
            {t("Cancel")}
          </Button>
        </DialogClose>
        <Button type="submit" onClick={handleExport}>
          <DownloadIcon />
          {t("Export")}
        </Button>
      </FormDialogFooter>
    </FormDialogShell>
  );
}
