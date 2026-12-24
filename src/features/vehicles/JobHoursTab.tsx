import { useState } from "react";
import { keepPreviousData } from "@tanstack/react-query";

import { AddRecordButton } from "@/components/ui/add-record-button";
import type { DateRangeValue } from "@/components/ui/date-range-picker";
import { PeriodPicker } from "@/components/ui/period-picker";
import { ClockIcon } from "@/components/ui/phosphor-icons";
import { StaleDataNotice, ZeroState } from "@/components/ui/state";
import { useBusiness } from "@/context/BusinessContext";
import { DATE_PERIODS } from "@/lib/date-periods";
import { errorText } from "@/lib/errors";
import { businessToday } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { JobHoursTable } from "./JobHoursTable";
import type { JobHoursRecord, VehicleRecord } from "./vehicles-storage";

/** The Vehicles page's Job hours tab: what the staff worked on every repair order in a period. */
export function JobHoursTab({ vehicles, onAdd, onEdit }: { vehicles: VehicleRecord[]; onAdd: () => void; onEdit: (entry: JobHoursRecord) => void }) {
  const { timeZone } = useBusiness();
  const [range, setRange] = useState<DateRangeValue>(() => DATE_PERIODS.month.range(businessToday(timeZone)));
  const { from, to } = range;
  // Neither day is All time; a range with one of them is half picked.
  const { data, error, refetch } = useRpcQuery(api.repairOrders.listJobHours, { from, to }, { enabled: Boolean(from) === Boolean(to), placeholderData: keepPreviousData });
  return (
    <>
      <PeriodPicker className="px-[var(--radius-lg)] pt-1" value={range} onChange={setRange} allTime />
      {error && data !== undefined ? <StaleDataNotice /> : null}
      {data?.length === 0 ? (
        <ZeroState
          icon={<ClockIcon />}
          title={t("No hours recorded in this period")}
          description={t("Record who worked on a repair order, on which day and for how long.")}
          action={<AddRecordButton kind="job_hours" onClick={onAdd} />}
        />
      ) : (
        <JobHoursTable entries={data} vehicles={vehicles} error={error ? errorText(error) : undefined} onRetry={() => void refetch()} onEdit={onEdit} />
      )}
    </>
  );
}
