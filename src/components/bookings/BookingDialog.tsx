import { useEffect, useRef, useState, useId } from "react";
import { Button } from "@/components/ui/button";
import { CurrencyPicker } from "@/components/ui/currency-picker";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Input, NumberInput } from "@/components/ui/input";
import { CountryPicker } from "@/components/ui/country-picker";
import { PhoneInput } from "@/components/ui/phone-input";
import { Field, FieldError, FieldLabel, FieldRow, FieldSection, useFieldRegistry, useFormFill } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import {
  Select,
  SelectContent,
  SelectOptions,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BOOKING_PLATFORM, DEFAULT_BOOKING_PLATFORM } from "@/components/bookings/booking-ui";
import { XIcon, PlusIcon, FloppyDiskIcon } from "@/components/ui/phosphor-icons";
import { useBusiness } from "@/context/BusinessContext";
import { businessToday, NUMERIC_DATE, parseDateValue } from "@/lib/formats";
import { saveBooking, type Booking, updateBooking } from "@/lib/bookings-storage";
import { toast } from "@/lib/toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { sanitizeEmail, sanitizeText } from "@/lib/sanitize";
import { bookingSchema, validateInput } from "@/lib/validation";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useTouristTaxLabel } from "@/hooks/use-tourist-tax-label";

/** The "YYYY-MM-DD" part of a stored date, or "" when there is none. */
const dateValueOf = (stored: string | undefined) => stored?.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? "";

interface BookingDialogProps {
  open: boolean;
  onClose: () => void;
  booking?: Booking;
  onSaved?: () => void;
}

const BookingDialog = ({
  open,
  onClose,
  booking,
  onSaved,
}: BookingDialogProps) => {
  const business = useBusiness();
  const { timeZone } = business;
  const uid = useId();
  const fields = useFieldRegistry();
  const [propertyName, setPropertyName] = useState("");
  const [platformBookingId, setPlatformBookingId] = useState("");
  const [platform, setPlatform] = useState<string>(DEFAULT_BOOKING_PLATFORM);
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestCountry, setGuestCountry] = useState("");
  const [guestTaxId, setGuestTaxId] = useState("");
  const [checkInDate, setCheckInDate] = useState("");
  const [checkOutDate, setCheckOutDate] = useState("");
  const [numNights, setNumNights] = useState("");
  const [numGuests, setNumGuests] = useState("");
  const [totalPrice, setTotalPrice] = useState("");
  const [currency, setCurrency] = useState<string | null>(null);
  const [touristTax, setTouristTax] = useState("");
  const [guestServiceFee, setGuestServiceFee] = useState("");
  const [hostServiceFee, setHostServiceFee] = useState("");
  const [grossRevenue, setGrossRevenue] = useState("");
  const [netAmount, setNetAmount] = useState("");
  const [saving, setSaving] = useState(false);

  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const touristTaxLabel = useTouristTaxLabel();

  // Shown under a field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<Partial<Record<"guestName" | "checkIn" | "checkOut", string>>>({});

  useFormFill(open, [booking?.id, organizationCurrency], () => {
    setErrors({});
    if (booking) {
      setPropertyName(booking.propertyName || "");
      setPlatformBookingId(booking.platformBookingId || "");
      setPlatform(booking.platform || DEFAULT_BOOKING_PLATFORM);
      setGuestName(booking.guestName || "");
      setGuestEmail(booking.guestEmail || "");
      setGuestPhone(booking.guestPhone || "");
      // Handle guestCountry explicitly - it can be null, undefined, or empty string
      // Use nullish coalescing to handle null/undefined, then fallback to empty string
      const countryValue = booking.guestCountry ?? "";
      setGuestCountry(countryValue);
      setGuestTaxId(booking.guestTaxId ?? "");

      setCheckInDate(dateValueOf(booking.checkInDate));
      setCheckOutDate(dateValueOf(booking.checkOutDate));

      setNumNights(booking.numNights?.toString() || "");
      setNumGuests(booking.numGuests?.toString() || "");
      setTotalPrice(booking.totalPrice?.toString() || "");
      setCurrency(booking.currency || organizationCurrency);
      setTouristTax(booking.touristTax?.toString() || "");
      setGuestServiceFee(booking.guestServiceFee?.toString() || "");
      setHostServiceFee(booking.hostServiceFee?.toString() || "");
      setGrossRevenue(booking.grossRevenue?.toString() || "");
      setNetAmount(booking.netAmount?.toString() || "");
    } else {
      // Reset for new booking
      setPropertyName("");
      setPlatformBookingId("");
      setPlatform(DEFAULT_BOOKING_PLATFORM);
      setGuestName("");
      setGuestEmail("");
      setGuestPhone("");
      setGuestCountry("");
      setGuestTaxId("");
      setCheckInDate("");
      setCheckOutDate("");
      setNumNights("");
      setNumGuests("");
      setTotalPrice("");
      setCurrency(organizationCurrency);
      setTouristTax("");
      setGuestServiceFee("");
      setHostServiceFee("");
      setGrossRevenue("");
      setNetAmount("");
    }
  });

  // Auto-calculate number of nights when dates change
  useEffect(() => {
    const checkIn = parseDateValue(checkInDate);
    const checkOut = parseDateValue(checkOutDate);
    if (checkIn && checkOut) {
      const diffTime = checkOut.getTime() - checkIn.getTime();
      const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
      if (diffDays > 0) {
        setNumNights(diffDays.toString());
      }
    }
  }, [checkInDate, checkOutDate]);

  const handleSave = async () => {
    const refused = {
      guestName: guestName.trim() ? undefined : t("Guest name is required"),
      checkIn: checkInDate ? undefined : t("Check-in date is required"),
      checkOut: checkOutDate ? undefined : t("Check-out date is required"),
    };
    setErrors(refused);
    const firstRefused = (["guestName", "checkIn", "checkOut"] as const).find((key) => refused[key]);
    if (firstRefused || !checkInDate || !checkOutDate) {
      fields.focus(firstRefused);
      return;
    }

    try {
      const validation = validateInput(bookingSchema, {
        businessCountry: business.countryAlpha2,
        propertyName: sanitizeText(propertyName, 200) || undefined,
        platformBookingId: sanitizeText(platformBookingId, 100) || undefined,
        platform: platform || DEFAULT_BOOKING_PLATFORM,
        guestName: sanitizeText(guestName, 200),
        guestEmail: sanitizeEmail(guestEmail, 255) || undefined,
        guestPhone: sanitizeText(guestPhone, 30) || undefined,
        guestCountry: sanitizeText(guestCountry, 100) || undefined,
        guestTaxId: sanitizeText(guestTaxId, 30) || undefined,
        checkInDate: checkInDate,
        checkOutDate: checkOutDate,
        numNights: numNights ? parseInt(numNights, 10) : 0,
        numGuests: numGuests ? parseInt(numGuests, 10) : 1,
        totalPrice: totalPrice ? parseFloat(totalPrice) : 0,
        currency: sanitizeText(currency ?? "", 10) || organizationCurrency,
        touristTax: touristTax ? parseFloat(touristTax) : 0,
        guestServiceFee: guestServiceFee
          ? parseFloat(guestServiceFee)
          : undefined,
        hostServiceFee: hostServiceFee
          ? parseFloat(hostServiceFee)
          : undefined,
        grossRevenue: grossRevenue ? parseFloat(grossRevenue) : undefined,
        netAmount: netAmount ? parseFloat(netAmount) : undefined,
      });

      if (!validation.success) {
        toast({
          title: t("Validation error"),
          description: validation.error || t("Please review booking details"),
          variant: "destructive",
        });
        return;
      }

      const payload = {
        platform: validation.data.platform ?? DEFAULT_BOOKING_PLATFORM,
        platformBookingId: validation.data.platformBookingId || "",
        propertyName: validation.data.propertyName,
        guestName: validation.data.guestName,
        guestEmail: validation.data.guestEmail || "",
        guestPhone: validation.data.guestPhone,
        guestCountry: validation.data.guestCountry,
        guestTaxId: validation.data.guestTaxId,
        checkInDate: validation.data.checkInDate,
        checkOutDate: validation.data.checkOutDate,
        numNights: validation.data.numNights,
        numGuests: validation.data.numGuests,
        totalPrice: validation.data.totalPrice,
        currency: validation.data.currency,
        touristTax: validation.data.touristTax,
        guestServiceFee: validation.data.guestServiceFee,
        hostServiceFee: validation.data.hostServiceFee,
        grossRevenue: validation.data.grossRevenue,
        netAmount: validation.data.netAmount,
        bookingDate: businessToday(timeZone),
      } satisfies Partial<Booking>;

      setSaving(true);
      if (booking) {
        await updateBooking(booking.id, payload);
      } else {
        await saveBooking(payload);
      }

      toast({
        title: booking ? t("Booking updated") : t("Booking saved"),
        description: booking
          ? t("The booking has been updated successfully.")
          : t("The booking has been saved successfully."),
          actions: [toastLinks.bookings()],
      });

      onSaved?.();
      onClose();
    } catch (error) {
      console.error("Error saving booking:", error);
      toast({
        title: t("Couldn't save changes"),
        description: t("Failed to save booking. Please try again."),
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialogShell showsMoney fields={fields}
      open={open}
      onClose={onClose}
      size="3xl"
      title={booking ? t("Edit Booking") : t("Add Booking")}
    >

      <div>
        <FieldSection title={t("Guest")}>
            <FieldRow>
              <Field name="guestName">
                <FieldLabel htmlFor={`${uid}-guestName`} required>
                  {t("Guest Name")}
                </FieldLabel>
                <Input
                  id={`${uid}-guestName`}
                  value={guestName}
                  onChange={(e) => {
                    setGuestName(e.target.value);
                    if (errors.guestName) setErrors((current) => ({ ...current, guestName: undefined }));
                  }}
                  placeholder={t("Enter guest name")}
                  maxLength={200}
                  aria-required="true"
                  aria-invalid={errors.guestName ? true : undefined}
                  aria-describedby={errors.guestName ? `${uid}-guestName-error` : undefined}
                />
                {errors.guestName ? <FieldError id={`${uid}-guestName-error`}>{errors.guestName}</FieldError> : null}
              </Field>
              <Field>
                <FieldLabel htmlFor={`${uid}-guestEmail`}>{t("Guest Email")}</FieldLabel>
                <Input
                  id={`${uid}-guestEmail`}
                  type="email"
                  value={guestEmail}
                  onChange={(e) => setGuestEmail(e.target.value)}
                  placeholder={t("Enter guest email")}
                  maxLength={255}
                />
              </Field>
            </FieldRow>

            <FieldRow>
              <Field>
                <FieldLabel htmlFor={`${uid}-guestPhone`}>{t("Guest Phone")}</FieldLabel>
                <PhoneInput
                  id={`${uid}-guestPhone`}
                  value={guestPhone}
                  onChange={setGuestPhone}
                  placeholder={t("Enter guest phone")}
                  country={guestCountry}
                />
              </Field>
              <CountryPicker
                id={`${uid}-guestCountry`}
                label={t("Guest Country")}
                value={guestCountry}
                onChange={setGuestCountry}
                clearable
              />
            </FieldRow>

            <Field>
              <FieldLabel htmlFor={`${uid}-guestTaxId`}>{t("Guest Tax ID")}</FieldLabel>
              <Input
                id={`${uid}-guestTaxId`}
                value={guestTaxId}
                onChange={(e) => setGuestTaxId(e.target.value)}
                placeholder={t("Enter tax ID")}
                maxLength={30}
              />
            </Field>
        </FieldSection>

        <FieldSection title={t("Reservation")}>
            <FieldRow>
              <DatePickerField
                name="checkIn"
                label={t("Check-in")}
                required
                error={errors.checkIn}
                value={checkInDate}
                onChange={(date) => {
                  setCheckInDate(date);
                  setErrors((current) => ({ ...current, checkIn: undefined }));
                }}
                displayFormat={NUMERIC_DATE}
              />

              <DatePickerField
                name="checkOut"
                label={t("Check-out")}
                required
                error={errors.checkOut}
                value={checkOutDate}
                onChange={(date) => {
                  setCheckOutDate(date);
                  setErrors((current) => ({ ...current, checkOut: undefined }));
                }}
                displayFormat={NUMERIC_DATE}
              />

            </FieldRow>

            <FieldRow>
              <Field>
                <FieldLabel htmlFor={`${uid}-numNights`}>{t("Nights")}</FieldLabel>
                <NumberInput
                  id={`${uid}-numNights`}
                  min="1"
                  max="3650"
                  step="1"
                  value={numNights}
                  onChange={(e) => setNumNights(e.target.value)}
                  placeholder={t("Enter number of nights")}
                />
              </Field>

              <Field>
                <FieldLabel htmlFor={`${uid}-numGuests`}>{t("Number of Guests")}</FieldLabel>
                <NumberInput
                  id={`${uid}-numGuests`}
                  min="1"
                  max="100"
                  step="1"
                  value={numGuests}
                  onChange={(e) => setNumGuests(e.target.value)}
                  placeholder={t("Enter number of guests")}
                />
              </Field>
            </FieldRow>
        </FieldSection>

        <FieldSection title={t("Payment")}>
            <FieldRow>
<CurrencyPicker id={`${uid}-currency`} label={t("Currency")} value={currency ?? ""} onChange={setCurrency} />
            </FieldRow>

            <FieldRow>
              <Field>
                <FieldLabel htmlFor={`${uid}-totalPrice`}>{t("Total Paid by Guest")}</FieldLabel>
                <MoneyInput
                  id={`${uid}-totalPrice`}
                  currencyCode={currency}
                  min="0"
                  value={totalPrice}
                  onChange={(e) => setTotalPrice(e.target.value)}
                  placeholder={t("Enter total amount")}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${uid}-touristTax`}>{touristTaxLabel}</FieldLabel>
                <MoneyInput
                  id={`${uid}-touristTax`}
                  currencyCode={currency}
                  min="0"
                  value={touristTax}
                  onChange={(e) => setTouristTax(e.target.value)}
                  placeholder={t("Enter the tax for this stay")}
                />
              </Field>
            </FieldRow>

            <FieldRow>
              <Field>
                <FieldLabel htmlFor={`${uid}-guestServiceFee`}>
                  {t("Guest Service Fee")}
                </FieldLabel>
                <MoneyInput
                  id={`${uid}-guestServiceFee`}
                  currencyCode={currency}
                  min="0"
                  value={guestServiceFee}
                  onChange={(e) => setGuestServiceFee(e.target.value)}
                  placeholder={t("Enter guest service fee")}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${uid}-hostServiceFee`}>{t("Host Service Fee")}</FieldLabel>
                <MoneyInput
                  id={`${uid}-hostServiceFee`}
                  currencyCode={currency}
                  min="0"
                  value={hostServiceFee}
                  onChange={(e) => setHostServiceFee(e.target.value)}
                  placeholder={t("Enter host service fee")}
                />
              </Field>
            </FieldRow>

            <FieldRow>
              <Field>
                <FieldLabel htmlFor={`${uid}-grossRevenue`}>{t("Gross Revenue")}</FieldLabel>
                <MoneyInput
                  id={`${uid}-grossRevenue`}
                  currencyCode={currency}
                  min="0"
                  value={grossRevenue}
                  onChange={(e) => setGrossRevenue(e.target.value)}
                  placeholder={t("Enter gross revenue")}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${uid}-netAmount`}>{t("Host Earnings")}</FieldLabel>
                <MoneyInput
                  id={`${uid}-netAmount`}
                  currencyCode={currency}
                  min="0"
                  value={netAmount}
                  onChange={(e) => setNetAmount(e.target.value)}
                  placeholder={t("Enter net amount")}
                />
              </Field>
            </FieldRow>
        </FieldSection>

        <FieldSection title={t("Listing")}>
            <FieldRow>
              <Field>
                <FieldLabel htmlFor={`${uid}-propertyName`}>{t("Listing Name")}</FieldLabel>
                <Input
                  id={`${uid}-propertyName`}
                  value={propertyName}
                  onChange={(e) => setPropertyName(e.target.value)}
                  placeholder={t("Enter listing name")}
                  maxLength={200}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${uid}-platform`}>{t("Platform")}</FieldLabel>
                <Select
                  value={platform}
                  onValueChange={setPlatform}
                >
                  <SelectTrigger id={`${uid}-platform`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectOptions options={BOOKING_PLATFORM.options()} />
                  </SelectContent>
                </Select>
              </Field>
            </FieldRow>

            <Field>
              <FieldLabel htmlFor={`${uid}-bookingId`}>{t("Booking ID")}</FieldLabel>
              <Input
                id={`${uid}-bookingId`}
                value={platformBookingId}
                onChange={(e) => setPlatformBookingId(e.target.value)}
                placeholder={t("Enter booking ID")}
                maxLength={100}
              />
            </Field>
        </FieldSection>

        <FormDialogFooter>
          <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
            <XIcon />
            {t("Cancel")}
          </Button>
          <Button type="submit" onClick={() => void handleSave()} loading={saving} loadingLabel={t("Saving…")}>
            {booking ? <FloppyDiskIcon /> : <PlusIcon />}
            {booking ? t("Update Booking") : t("Add Booking")}
          </Button>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
  );
};

export default BookingDialog;
