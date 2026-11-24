import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { useParams } from "react-router-dom";
import { useTheme } from "next-themes";
import {
  CalendarGlyph,
  Check,
  Clock,
  Monitor,
  Moon,
  MapPin,
  Sun,
  User,
} from "@/components/ui/phosphor-icons";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { getLanguage, setLanguage, t, type Language } from "@/lib/i18n";
import { resolveAppointmentTopicForStaff } from "@/lib/appointment-scheduling";
import { cn } from "@/lib/utils";

type BookingDay = { date: string; slots: string[] };
type BookingService = {
  id: string;
  name: string;
  locationId: string | null;
  durationMinutes: number;
  price: number;
};
type BookingStaff = {
  id: string;
  name: string;
  color: string | null;
  locationId: string | null;
  serviceIds: string[];
  serviceOverrides: Record<
    string,
    { durationMinutes?: number | null; price?: number | null }
  >;
};
type BookingPayload = {
  orgName: string;
  locationId: string | null;
  slotMinutes: number;
  layout: "standard" | "compact";
  customerSelfManage: boolean;
  theme: {
    template: "classic" | "minimal" | "bold";
    radius: "sharp" | "small" | "large" | "round";
    accentColor: string;
    languages: Array<"el" | "en">;
    defaultLanguage: "el" | "en";
    currency: string;
    timezone: string;
    homeUrl: string;
    logoUrl: string | null;
  };
  resources: {
    locations: Array<{ id: string; name: string }>;
    services: BookingService[];
    staff: BookingStaff[];
  };
  days: BookingDay[];
};

const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(
    getLanguage() === "el" ? "el-GR" : "en-GB",
    { weekday: "short", day: "numeric", month: "short" },
  );

const Choice = ({
  selected,
  onClick,
  title,
  description,
  color,
}: {
  selected: boolean;
  onClick: () => void;
  title: string;
  description?: string;
  color?: string | null;
}) => (
  <button
    type="button"
    onClick={onClick}
    className={cn(
      "booking-choice flex w-full items-center gap-3 border p-3 text-left transition-colors",
      selected
        ? "border-primary bg-primary/10"
        : "border-border bg-card hover:border-border-strong hover:bg-muted/40",
    )}
    data-selected={selected}
  >
    {color ? (
      <span
        className="h-9 w-1 shrink-0 rounded-full"
        style={{ backgroundColor: color }}
        aria-hidden="true"
      />
    ) : null}
    <span className="min-w-0 flex-1">
      <span className="block truncate font-medium">{title}</span>
      {description ? (
        <span className="block truncate text-xs text-muted-foreground">
          {description}
        </span>
      ) : null}
    </span>
    {selected ? <Check className="size-4 shrink-0 text-primary" /> : null}
  </button>
);

export default function BookingPage() {
  const { token = "" } = useParams();
  const { theme, setTheme } = useTheme();
  const [, rerenderLanguage] = useState(0);
  const [payload, setPayload] = useState<BookingPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [locationId, setLocationId] = useState("");
  const [serviceId, setServiceId] = useState("");
  const [staffId, setStaffId] = useState("");
  const [selectedDate, setSelectedDate] = useState("");
  const [selectedTime, setSelectedTime] = useState("");
  const [form, setForm] = useState({
    name: "",
    phone: "",
    email: "",
    notes: "",
  });
  const [busy, setBusy] = useState(false);
  const bookingMutationIdRef = useRef<string | null>(null);
  const [confirmed, setConfirmed] = useState<{
    date: string;
    time: string;
    manageToken: string | null;
  } | null>(null);
  const [languageInitialized, setLanguageInitialized] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/booking/${encodeURIComponent(token)}`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body?.error ?? t("Unavailable"));
        if (cancelled) return;
        setPayload(body as BookingPayload);
      })
      .catch((reason) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : String(reason));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    if (!payload?.theme || languageInitialized) return;
    const available = payload.theme.languages.length
      ? payload.theme.languages
      : (["el", "en"] as const);
    const current = getLanguage();
    if (!(available as readonly string[]).includes(current)) {
      setLanguage(payload.theme.defaultLanguage);
      rerenderLanguage((value) => value + 1);
    }
    setLanguageInitialized(true);
  }, [languageInitialized, payload?.theme]);

  useEffect(() => {
    if (locationId || !payload) return;
    const initialLocation =
      payload.locationId ||
      (payload.resources.locations.length === 1
        ? payload.resources.locations[0]?.id
        : "");
    if (initialLocation) setLocationId(initialLocation);
  }, [locationId, payload]);

  useEffect(() => {
    if (!serviceId || !staffId) return;
    let cancelled = false;
    setSelectedDate("");
    setSelectedTime("");
    const query = new URLSearchParams({ serviceId, staffId, locationId });
    fetch(`/api/booking/${encodeURIComponent(token)}?${query}`)
      .then(async (response) => {
        const body = await response.json();
        if (!response.ok) throw new Error(body?.error ?? t("Unavailable"));
        if (!cancelled) setPayload(body as BookingPayload);
      })
      .catch((reason) => {
        if (!cancelled) {
          setError(reason instanceof Error ? reason.message : String(reason));
        }
      });
    return () => {
      cancelled = true;
    };
  }, [locationId, serviceId, staffId, token]);

  const locations = payload?.resources.locations ?? [];
  const activeLocation = locations.find((location) => location.id === locationId);
  const services = useMemo(
    () =>
      (payload?.resources.services ?? []).filter(
        (service) => !locationId || !service.locationId || service.locationId === locationId,
      ),
    [locationId, payload?.resources.services],
  );
  const staff = useMemo(
    () =>
      (payload?.resources.staff ?? []).filter(
        (person) =>
          (!locationId || !person.locationId || person.locationId === locationId) &&
          (!serviceId || person.serviceIds.length === 0 || person.serviceIds.includes(serviceId)),
      ),
    [locationId, payload?.resources.staff, serviceId],
  );
  const activeStaff = staff.find((person) => person.id === staffId);
  const baseService = services.find((service) => service.id === serviceId);
  const activeService = useMemo(() => {
    if (!baseService) return undefined;
    return resolveAppointmentTopicForStaff(
      baseService,
      activeStaff?.serviceOverrides,
    );
  }, [activeStaff, baseService]);
  const activeDay = payload?.days.find((day) => day.date === selectedDate);
  const currency = payload?.theme.currency || "EUR";
  const formatMoney = (value: number) =>
    value.toLocaleString(getLanguage() === "el" ? "el-GR" : "en-GB", {
      style: "currency",
      currency,
    });

  const submit = async () => {
    if (!selectedDate || !selectedTime || !locationId || !serviceId || !staffId) return;
    setBusy(true);
    setError(null);
    try {
      bookingMutationIdRef.current ??= crypto.randomUUID();
      const response = await fetch(`/api/booking/${encodeURIComponent(token)}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": bookingMutationIdRef.current,
        },
        body: JSON.stringify({
          date: selectedDate,
          time: selectedTime,
          locationId,
          serviceId,
          staffId,
          ...form,
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body?.error ?? t("Something went wrong"));
      setConfirmed({
        date: selectedDate,
        time: selectedTime,
        manageToken: body.manageToken ?? null,
      });
      bookingMutationIdRef.current = null;
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  };

  const changeLanguage = (language: Language) => {
    setLanguage(language);
    rerenderLanguage((value) => value + 1);
  };

  return (
    <div
      className="korvin-booking-page min-h-screen px-3 py-4 sm:px-6 sm:py-8"
      data-template={payload?.theme.template || "classic"}
      data-radius={payload?.theme.radius || "small"}
      style={
        {
          "--booking-accent": payload?.theme.accentColor || "#111114",
        } as CSSProperties
      }
    >
      <div className="mx-auto w-full max-w-6xl space-y-5">
        <header className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            {payload?.theme.logoUrl ? (
              <img
                src={payload.theme.logoUrl}
                alt={payload.orgName}
                className="h-10 max-w-40 object-contain"
              />
            ) : null}
            <div className="min-w-0">
              <p className="korvin-eyebrow truncate">{payload?.orgName || "LM Korvin"}</p>
              <h1 className="text-2xl font-semibold tracking-tight">
                {t("Book an appointment")}
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {(payload?.theme.languages ?? ["el", "en"]).length > 1 ? (
              <Select
                value={getLanguage()}
                onValueChange={(language) => changeLanguage(language as Language)}
              >
                <SelectTrigger className="w-[7.5rem]" aria-label={t("Change language")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {payload?.theme.languages.includes("el") ? <SelectItem value="el">Ελληνικά</SelectItem> : null}
                  {payload?.theme.languages.includes("en") ? <SelectItem value="en">English</SelectItem> : null}
                </SelectContent>
              </Select>
            ) : null}
            <div className="flex overflow-hidden rounded-md border border-border" role="group" aria-label={t("Change theme")}>
              {([
                ["system", Monitor],
                ["light", Sun],
                ["dark", Moon],
              ] as const).map(([mode, Icon]) => (
                <Button
                  key={mode}
                  type="button"
                  variant={theme === mode ? "secondary" : "ghost"}
                  size="icon"
                  className="rounded-none border-l border-border first:border-l-0"
                  onClick={() => setTheme(mode)}
                  aria-label={t(mode === "system" ? "System theme" : mode === "light" ? "Light theme" : "Dark theme")}
                >
                  <Icon className="h-4 w-4" />
                </Button>
              ))}
            </div>
          </div>
        </header>

        {error && !payload ? (
          <Card><CardContent className="py-12 text-center text-muted-foreground">{error}</CardContent></Card>
        ) : confirmed ? (
          <Card className="mx-auto max-w-xl">
            <CardContent className="space-y-4 py-12 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary"><Check className="size-6" /></span>
              <div>
                <h2 className="text-xl font-semibold">{t("Your appointment is booked!")}</h2>
                <p className="mt-1 text-muted-foreground">{dayLabel(confirmed.date)} · {confirmed.time}</p>
              </div>
              {confirmed.manageToken ? (
                <Button asChild variant="outline">
                  <a href={`/book/manage/${confirmed.manageToken}`}>{t("Manage booking")}</a>
                </Button>
              ) : null}
            </CardContent>
          </Card>
        ) : !payload ? (
          <Card><CardContent className="py-12 text-center text-muted-foreground">{t("Loading…")}</CardContent></Card>
        ) : payload.resources.locations.length === 0 ||
          payload.resources.services.length === 0 ||
          payload.resources.staff.length === 0 ? (
          <Card><CardContent className="py-12 text-center text-muted-foreground">{t("Online booking is not configured yet.")}</CardContent></Card>
        ) : (
          <>
            <div className="flex gap-2 overflow-x-auto pb-1" aria-label={t("Booking progress")}>
              {[t("Location"), t("Appointment topic"), t("Staff member"), t("Date & time"), t("Details")].map((label, index) => {
                const completed = [Boolean(locationId), Boolean(serviceId), Boolean(staffId), Boolean(selectedTime), Boolean(confirmed)][index];
                return <span key={label} className={cn("shrink-0 rounded-full border px-3 py-1 text-xs", completed ? "border-primary bg-primary/10 text-primary" : "border-border text-muted-foreground")}>{index + 1}. {label}</span>;
              })}
            </div>
            <div className={cn("grid gap-5", payload.layout === "standard" && "lg:grid-cols-[minmax(0,1fr)_20rem]") }>
              <div className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle className="flex items-center gap-2 text-base">
                      <MapPin className="size-4 shrink-0" />
                      {t("Choose location")}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="grid gap-2 sm:grid-cols-2">
                    {locations.map((location) => (
                      <Choice
                        key={location.id}
                        selected={locationId === location.id}
                        onClick={() => {
                          setLocationId(location.id);
                          setServiceId("");
                          setStaffId("");
                          setSelectedDate("");
                          setSelectedTime("");
                        }}
                        title={location.name}
                      />
                    ))}
                  </CardContent>
                </Card>
                {locationId ? <Card><CardHeader><CardTitle className="text-base">{t("Choose appointment topic")}</CardTitle></CardHeader><CardContent className="grid gap-2 sm:grid-cols-2">{services.map((service) => <Choice key={service.id} selected={serviceId === service.id} onClick={() => { setServiceId(service.id); setStaffId(""); }} title={service.name} description={`${service.durationMinutes} ${t("minutes")} · ${formatMoney(service.price)}`} />)}</CardContent></Card> : null}
              {serviceId ? <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><User className="size-4 shrink-0" />{t("Choose staff member")}</CardTitle></CardHeader><CardContent className="grid gap-2 sm:grid-cols-2">{staff.map((person) => { const selectedService = services.find((service) => service.id === serviceId); const override = person.serviceOverrides?.[serviceId]; const price = override?.price ?? selectedService?.price ?? 0; const duration = override?.durationMinutes ?? selectedService?.durationMinutes ?? payload.slotMinutes; return <Choice key={person.id} selected={staffId === person.id} onClick={() => setStaffId(person.id)} title={person.name} description={`${duration} ${t("minutes")} · ${formatMoney(price)}`} color={person.color} />; })}</CardContent></Card> : null}
              {staffId ? <Card><CardHeader><CardTitle className="flex items-center gap-2 text-base"><CalendarGlyph className="size-4 shrink-0" />{t("Choose date and time")}</CardTitle></CardHeader><CardContent className="space-y-4"><div className="flex gap-2 overflow-x-auto pb-1">{payload.days.map((day) => <Button key={day.date} type="button" variant={selectedDate === day.date ? "default" : "outline"} className="shrink-0" onClick={() => { setSelectedDate(day.date); setSelectedTime(""); }}>{dayLabel(day.date)}</Button>)}</div>{activeDay ? <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">{activeDay.slots.map((slot) => <Button key={slot} type="button" variant={selectedTime === slot ? "default" : "outline"} onClick={() => setSelectedTime(slot)}><Clock />{slot}</Button>)}</div> : <p className="text-sm text-muted-foreground">{t("Choose a date to see available times.")}</p>}</CardContent></Card> : null}
              {selectedTime ? <Card><CardHeader><CardTitle className="text-base">{t("Your details")}</CardTitle></CardHeader><CardContent className="grid gap-4 sm:grid-cols-2"><Field><FieldLabel>{t("Name")} *</FieldLabel><Input value={form.name} onChange={(event) => setForm((current) => ({ ...current, name: event.target.value }))} placeholder={t("Full name")} /></Field><Field><FieldLabel>{t("Phone")} *</FieldLabel><Input type="tel" value={form.phone} onChange={(event) => setForm((current) => ({ ...current, phone: event.target.value }))} placeholder={t("Phone number")} /></Field><Field className="sm:col-span-2"><FieldLabel>{t("Email")}</FieldLabel><Input type="email" value={form.email} onChange={(event) => setForm((current) => ({ ...current, email: event.target.value }))} placeholder="name@example.com" /></Field><Field className="sm:col-span-2"><FieldLabel>{t("Notes")}</FieldLabel><Textarea value={form.notes} onChange={(event) => setForm((current) => ({ ...current, notes: event.target.value }))} placeholder={t("Anything the team should know before your appointment?")} /></Field>{error ? <p className="text-sm text-destructive sm:col-span-2">{error}</p> : null}<Button className="sm:col-span-2" disabled={busy || !form.name.trim() || !form.phone.trim()} onClick={() => void submit()}>{busy ? t("Booking…") : t("Confirm booking")}</Button></CardContent></Card> : null}
              </div>
              {payload.layout === "standard" ? <aside className="h-fit space-y-3 rounded-lg border border-border bg-card p-4 lg:sticky lg:top-6"><p className="font-semibold">{t("Your appointment")}</p>{activeLocation ? <p className="flex items-center gap-2 text-sm"><MapPin className="h-4 w-4 text-muted-foreground" />{activeLocation.name}</p> : null}{activeService ? <div><p className="text-sm font-medium">{activeService.name}</p><p className="text-xs text-muted-foreground">{activeService.durationMinutes} {t("minutes")}</p></div> : <p className="text-sm text-muted-foreground">{t("Choose an appointment topic to begin.")}</p>}{activeStaff ? <p className="text-sm">{activeStaff.name}</p> : null}{selectedDate && selectedTime ? <p className="text-sm">{dayLabel(selectedDate)} · {selectedTime}</p> : null}{activeService ? <p className="border-t border-border pt-3 font-mono font-semibold">{formatMoney(activeService.price)}</p> : null}</aside> : null}
            </div>
          </>
        )}
        {payload?.theme.homeUrl ? (
          <footer className="flex justify-center border-t border-border pt-4 text-sm">
            <a href={payload.theme.homeUrl} className="text-muted-foreground hover:text-foreground">
              {t("Back to home")}
            </a>
          </footer>
        ) : null}
      </div>
    </div>
  );
}
