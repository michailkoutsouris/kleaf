import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { CalendarGlyph, Clock, X } from "@/components/ui/phosphor-icons";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDate } from "@/lib/formats";
import { t } from "@/lib/i18n";

type ManagePayload = {
  orgName: string;
  cancelNoticeHours: number;
  appointment: {
    reference: string;
    scheduledStart: string;
    scheduledEnd: string | null;
    status: string;
    version: number;
    customerName: string | null;
  };
  days: Array<{ date: string; slots: string[] }>;
};

const formatWhen = (value: string) =>
  formatDate(value, {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

const dayLabel = (value: string) =>
  formatDate(new Date(`${value}T12:00:00`), {
    weekday: "short",
    day: "numeric",
    month: "short",
  });

export default function ManageBookingPage() {
  const { manageToken = "" } = useParams();
  const [payload, setPayload] = useState<ManagePayload | null>(null);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const pendingMutationRef = useRef<{
    request: string;
    id: string;
  } | null>(null);

  const load = () =>
    fetch(`/api/booking/manage/${encodeURIComponent(manageToken)}`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body?.error ?? t("Booking not found"));
        setPayload(body as ManagePayload);
      })
      .catch((reason) =>
        setError(reason instanceof Error ? reason.message : String(reason)),
      );

  useEffect(() => {
    void load();
  }, [manageToken]);

  const update = async (body: Record<string, unknown>) => {
    setBusy(true);
    setError(null);
    try {
      const serializedBody = JSON.stringify({
        ...body,
        expectedVersion: payload?.appointment.version,
      });
      if (pendingMutationRef.current?.request !== serializedBody) {
        pendingMutationRef.current = {
          request: serializedBody,
          id: crypto.randomUUID(),
        };
      }
      const response = await fetch(
        `/api/booking/manage/${encodeURIComponent(manageToken)}`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": pendingMutationRef.current.id,
          },
          body: serializedBody,
        },
      );
      const result = await response.json();
      if (!response.ok) throw new Error(result?.error ?? t("Something went wrong"));
      setDate("");
      setTime("");
      pendingMutationRef.current = null;
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const activeDay = payload?.days.find((day) => day.date === date);

  return (
    <div className="min-h-screen bg-background px-4 py-8 text-foreground">
      <div className="mx-auto w-full max-w-2xl space-y-5">
        <header>
          <p className="korvin-eyebrow">{payload?.orgName || "LM Korvin"}</p>
          <h1 className="text-2xl font-semibold">{t("Manage booking")}</h1>
        </header>
        {error && !payload ? (
          <Card><CardContent className="py-10 text-center text-muted-foreground">{error}</CardContent></Card>
        ) : !payload ? (
          <Card><CardContent className="py-10 text-center text-muted-foreground">{t("Loading…")}</CardContent></Card>
        ) : (
          <>
            <Card>
              <CardHeader><CardTitle className="text-base">{t("Current appointment")}</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                <p className="font-medium">{payload.appointment.customerName}</p>
                <p className="text-sm text-muted-foreground">{formatWhen(payload.appointment.scheduledStart)}</p>
                <p className="text-xs text-muted-foreground">{t("Reference")}: {payload.appointment.reference}</p>
                <p className="text-xs text-muted-foreground">{t("Changes are allowed up to")} {payload.cancelNoticeHours}h {t("before the appointment.")}</p>
              </CardContent>
            </Card>
            {payload.appointment.status !== "cancelled" ? (
              <Card>
                <CardHeader><CardTitle className="flex items-center gap-2 text-base"><CalendarGlyph className="size-4 shrink-0" />{t("Reschedule")}</CardTitle></CardHeader>
                <CardContent className="space-y-4">
                  <div className="flex gap-2 overflow-x-auto pb-1">
                    {payload.days.map((day) => (
                      <Button key={day.date} variant={date === day.date ? "default" : "outline"} className="shrink-0" onClick={() => { setDate(day.date); setTime(""); }}>
                        {dayLabel(day.date)}
                      </Button>
                    ))}
                  </div>
                  {activeDay ? (
                    <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                      {activeDay.slots.map((slot) => (
                        <Button key={slot} variant={time === slot ? "default" : "outline"} onClick={() => setTime(slot)}><Clock />{slot}</Button>
                      ))}
                    </div>
                  ) : null}
                  {error ? <p className="text-sm text-destructive">{error}</p> : null}
                  <div className="grid gap-2 sm:grid-cols-2">
                    <Button disabled={busy || !date || !time} onClick={() => void update({ action: "reschedule", date, time })}>{t("Confirm new time")}</Button>
                    <Button variant="destructive" disabled={busy} onClick={() => void update({ action: "cancel" })}><X />{t("Cancel booking")}</Button>
                  </div>
                </CardContent>
              </Card>
            ) : (
              <Card><CardContent className="py-10 text-center text-muted-foreground">{t("This booking has been cancelled.")}</CardContent></Card>
            )}
          </>
        )}
      </div>
    </div>
  );
}
