import { useEffect, useRef, useState, useId } from "react";
import { Button } from "@/components/ui/button";
import { CurrencySelect } from "@/components/ui/currency-select";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Input } from "@/components/ui/input";
import { CountryDropdown } from "@/components/ui/country-dropdown";
import { PhoneInput } from "@/components/ui/phone-input";
import { Field, FieldError, FieldLabel, FieldSection, useFieldRegistry } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { XIcon, PlusIcon, FloppyDiskIcon } from "@/components/ui/phosphor-icons";
import { businessToday, NUMERIC_DATE } from "@/lib/formats";
import { saveBooking, type Booking, updateBooking } from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import { toastLinks } from "@/lib/toast-actions";
import { t } from "@/lib/i18n";
import { formatISO } from "date-fns";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { sanitizeEmail, sanitizeText } from "@/lib/sanitize";
import { bookingSchema, validateInput } from "@/lib/validation";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
import { useTouristTaxLabel } from "@/hooks/use-tourist-tax-label";
import { resolveDefaultPhoneCountryAlpha2 } from "@/shared/phone";

// Helper function to safely parse and format date strings
const parseDateString = (dateStr: string): Date | null => {
  if (!dateStr || !dateStr.trim()) {
    return null;
  }
  try {
    // Extract just the date part (YYYY-MM-DD) from any format
    const match = dateStr.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (match) {
      return new Date(match[0] + "T00:00:00");
    }
    return null;
  } catch {
    return null;
  }
};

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
  const uid = useId();
  const fields = useFieldRegistry();
  const [propertyName, setPropertyName] = useState("");
  const [platformBookingId, setPlatformBookingId] = useState("");
  const [platform, setPlatform] = useState("airbnb");
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestCountry, setGuestCountry] = useState("");
  const [guestTaxId, setGuestTaxId] = useState("000000000");
  const [checkInDate, setCheckInDate] = useState<Date | undefined>(undefined);
  const [checkOutDate, setCheckOutDate] = useState<Date | undefined>(undefined);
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

  const { toast } = useToast();
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();
  const touristTaxLabel = useTouristTaxLabel();

  // Shown under a field once a save is refused for it, and cleared as it is corrected.
  const [errors, setErrors] = useState<Partial<Record<"guestName" | "checkIn" | "checkOut", string>>>({});

  // Filled while rendering, keyed on the record: with every section on one
  // page each field mounts at once, and the phone field writes a calling code
  // into an empty value as it mounts, which an effect's later fill would lose to.
  const [filledFor, setFilledFor] = useState<{ open: boolean; id?: string; currency?: string }>({ open: false });
  if (filledFor.open !== open || filledFor.id !== booking?.id || filledFor.currency !== organizationCurrency) {
    setFilledFor({ open, id: booking?.id, currency: organizationCurrency });
    if (open) {
      setErrors({});
      if (booking) {
        setPropertyName(booking.property_name || "");
        setPlatformBookingId(booking.platform_booking_id || "");
        setPlatform(booking.platform || "airbnb");
        setGuestName(booking.guest_name || "");
        setGuestEmail(booking.guest_email || "");
        setGuestPhone(booking.guest_phone || "");
        // Handle guest_country explicitly - it can be null, undefined, or empty string
        // Use nullish coalescing to handle null/undefined, then fallback to empty string
        const countryValue = booking.guest_country ?? "";
        setGuestCountry(countryValue);
        setGuestTaxId(booking.guest_tax_id || "000000000");

        const checkIn = parseDateString(booking.check_in_date);
        const checkOut = parseDateString(booking.check_out_date);
        setCheckInDate(checkIn || undefined);
        setCheckOutDate(checkOut || undefined);

        setNumNights(booking.num_nights?.toString() || "");
        setNumGuests(booking.num_guests?.toString() || "");
        setTotalPrice(booking.total_price?.toString() || "");
        setCurrency(booking.currency || organizationCurrency);
        setTouristTax(booking.tourist_tax?.toString() || "");
        setGuestServiceFee(booking.guest_service_fee?.toString() || "");
        setHostServiceFee(booking.host_service_fee?.toString() || "");
        setGrossRevenue(booking.gross_revenue?.toString() || "");
        setNetAmount(booking.net_amount?.toString() || "");
      } else {
        // Reset for new booking
        setPropertyName("");
        setPlatformBookingId("");
        setPlatform("airbnb");
        setGuestName("");
        setGuestEmail("");
        setGuestPhone("");
        setGuestCountry("");
        setGuestTaxId("000000000");
        setCheckInDate(undefined);
        setCheckOutDate(undefined);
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
    }
  }

  // Auto-calculate number of nights when dates change
  useEffect(() => {
    if (checkInDate && checkOutDate) {
      const diffTime = checkOutDate.getTime() - checkInDate.getTime();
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
        property_name: sanitizeText(propertyName, 200) || undefined,
        platform_booking_id: sanitizeText(platformBookingId, 100) || undefined,
        platform: platform || "airbnb",
        guest_name: sanitizeText(guestName, 200),
        guest_email: sanitizeEmail(guestEmail, 255) || undefined,
        guest_phone: sanitizeText(guestPhone, 30) || undefined,
        guest_country: sanitizeText(guestCountry, 100) || undefined,
        guest_tax_id: sanitizeText(guestTaxId, 30) || undefined,
        check_in_date: formatISO(checkInDate, { representation: "date" }),
        check_out_date: formatISO(checkOutDate, { representation: "date" }),
        num_nights: numNights ? parseInt(numNights, 10) : 0,
        num_guests: numGuests ? parseInt(numGuests, 10) : 1,
        total_price: totalPrice ? parseFloat(totalPrice) : 0,
        currency: sanitizeText(currency ?? "", 10) || organizationCurrency,
        tourist_tax: touristTax ? parseFloat(touristTax) : 0,
        guest_service_fee: guestServiceFee
          ? parseFloat(guestServiceFee)
          : undefined,
        host_service_fee: hostServiceFee
          ? parseFloat(hostServiceFee)
          : undefined,
        gross_revenue: grossRevenue ? parseFloat(grossRevenue) : undefined,
        net_amount: netAmount ? parseFloat(netAmount) : undefined,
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
        platform: validation.data.platform ?? "airbnb",
        platform_booking_id: validation.data.platform_booking_id || "",
        property_name: validation.data.property_name,
        guest_name: validation.data.guest_name,
        guest_email: validation.data.guest_email || "",
        guest_phone: validation.data.guest_phone,
        guest_country: validation.data.guest_country,
        guest_tax_id: validation.data.guest_tax_id,
        check_in_date: validation.data.check_in_date,
        check_out_date: validation.data.check_out_date,
        num_nights: validation.data.num_nights,
        num_guests: validation.data.num_guests,
        total_price: validation.data.total_price,
        currency: validation.data.currency,
        tourist_tax: validation.data.tourist_tax,
        guest_service_fee: validation.data.guest_service_fee,
        host_service_fee: validation.data.host_service_fee,
        gross_revenue: validation.data.gross_revenue,
        net_amount: validation.data.net_amount,
        booking_date: businessToday(),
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
    <FormDialogShell fields={fields}
      open={open}
      onClose={onClose}
      size="3xl"
      title={booking ? t("Edit Booking") : t("Add Booking")}
    >

      <div>
        <FieldSection title={t("Guest")}>
            <div className="grid gap-4 grid-cols-2">
              <Field name="guestName">
                <FieldLabel htmlFor={`${uid}-guestName`}>
                  {t("Guest Name")} <span className="kleaf-dialog-required">*</span>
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
            </div>

            <div className="grid gap-4 grid-cols-2">
              <Field>
                <FieldLabel htmlFor={`${uid}-guestPhone`}>{t("Guest Phone")}</FieldLabel>
                <PhoneInput
                  id={`${uid}-guestPhone`}
                  value={guestPhone}
                  onChange={(e) => setGuestPhone(e.target.value)}
                  placeholder={t("Enter guest phone")}
                  defaultCountry={resolveDefaultPhoneCountryAlpha2({
                    country: guestCountry,
                    rawInput: guestPhone,
                  })}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${uid}-guestCountry`}>{t("Guest Country")}</FieldLabel>
                <CountryDropdown
                  id={`${uid}-guestCountry`}
                  defaultValue={guestCountry}
                  onChange={(selectedCountry) =>
                    setGuestCountry(selectedCountry?.alpha3 || "")
                  }
                  placeholder={t("Select a country")}
                  allowClear
                />
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor={`${uid}-guestTaxId`}>{t("Guest Tax ID")}</FieldLabel>
              <Input
                id={`${uid}-guestTaxId`}
                value={guestTaxId}
                onChange={(e) => setGuestTaxId(e.target.value)}
                placeholder={t("Enter guest tax ID (default: 000000000)")}
                maxLength={30}
              />
            </Field>
        </FieldSection>

        <FieldSection title={t("Reservation")}>
            <div className="grid gap-4 grid-cols-2">
              <Field name="checkIn" invalid={Boolean(errors.checkIn)}>
                <DatePickerField
                  label={t("Check-in")}
                  required
                  value={checkInDate}
                  onChange={(date) => {
                    setCheckInDate(date);
                    setErrors((current) => ({ ...current, checkIn: undefined }));
                  }}
                  displayFormat={NUMERIC_DATE}
                />
                {errors.checkIn ? <FieldError>{errors.checkIn}</FieldError> : null}
              </Field>

              <Field name="checkOut" invalid={Boolean(errors.checkOut)}>
                <DatePickerField
                  label={t("Check-out")}
                  required
                  value={checkOutDate}
                  onChange={(date) => {
                    setCheckOutDate(date);
                    setErrors((current) => ({ ...current, checkOut: undefined }));
                  }}
                  displayFormat={NUMERIC_DATE}
                />
                {errors.checkOut ? <FieldError>{errors.checkOut}</FieldError> : null}
              </Field>

            </div>

            <div className="grid gap-4 grid-cols-2">
              <Field>
                <FieldLabel htmlFor={`${uid}-numNights`}>{t("Nights")}</FieldLabel>
                <Input
                  id={`${uid}-numNights`}
                  type="number"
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
                <Input
                  id={`${uid}-numGuests`}
                  type="number"
                  min="1"
                  max="100"
                  step="1"
                  value={numGuests}
                  onChange={(e) => setNumGuests(e.target.value)}
                  placeholder={t("Enter number of guests")}
                />
              </Field>
            </div>
        </FieldSection>

        <FieldSection title={t("Payment")}>
            <div className="grid gap-4 grid-cols-2">
<Field>
                <FieldLabel htmlFor={`${uid}-currency`}>{t("Currency")}</FieldLabel>
                <CurrencySelect
                  value={currency ?? undefined}
                  onValueChange={setCurrency}
                  id={`${uid}-currency`}
                />
              </Field>
            </div>

            <div className="grid gap-4 grid-cols-2">
              <Field>
                <FieldLabel htmlFor={`${uid}-totalPrice`}>{t("Total Paid by Guest")}</FieldLabel>
                <MoneyInput
                  id={`${uid}-totalPrice`}
                  currencyCode={currency}
                  min="0"
                  max="99999999.99"
                  step="0.01"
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
                  max="99999999.99"
                  step="0.01"
                  value={touristTax}
                  onChange={(e) => setTouristTax(e.target.value)}
                  placeholder={t("Enter the tax for this stay")}
                />
              </Field>
            </div>

            <div className="grid gap-4 grid-cols-2">
              <Field>
                <FieldLabel htmlFor={`${uid}-guestServiceFee`}>
                  {t("Guest Service Fee")}
                </FieldLabel>
                <MoneyInput
                  id={`${uid}-guestServiceFee`}
                  currencyCode={currency}
                  min="0"
                  max="99999999.99"
                  step="0.01"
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
                  max="99999999.99"
                  step="0.01"
                  value={hostServiceFee}
                  onChange={(e) => setHostServiceFee(e.target.value)}
                  placeholder={t("Enter host service fee")}
                />
              </Field>
            </div>

            <div className="grid gap-4 grid-cols-2">
              <Field>
                <FieldLabel htmlFor={`${uid}-grossRevenue`}>{t("Gross Revenue")}</FieldLabel>
                <MoneyInput
                  id={`${uid}-grossRevenue`}
                  currencyCode={currency}
                  min="0"
                  max="99999999.99"
                  step="0.01"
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
                  max="99999999.99"
                  step="0.01"
                  value={netAmount}
                  onChange={(e) => setNetAmount(e.target.value)}
                  placeholder={t("Enter net amount")}
                />
              </Field>
            </div>
        </FieldSection>

        <FieldSection title={t("Listing")}>
            <div className="grid gap-4 grid-cols-2">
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
                    <SelectItem value="airbnb">{t("Airbnb")}</SelectItem>
                    <SelectItem value="booking">{t("Booking.com")}</SelectItem>
                    <SelectItem value="vrbo">{t("VRBO")}</SelectItem>
                    <SelectItem value="other">{t("Other")}</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
            </div>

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
