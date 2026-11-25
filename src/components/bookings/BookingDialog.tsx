import { useState, useEffect } from "react";
import {
  Dialog,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { CurrencySelect } from "@/components/ui/currency-select";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Input } from "@/components/ui/input";
import { CountryDropdown } from "@/components/ui/country-dropdown";
import { PhoneInput } from "@/components/ui/phone-input";
import { Field, FieldLabel } from "@/components/ui/field";
import { MoneyInput } from "@/components/ui/money-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { TabsTrigger } from "@/components/ui/tabs";
import { User, CalendarGlyph, Home, X, Plus, Save } from "@/components/ui/phosphor-icons";
import { TabbedFormContent, TabbedFormShell } from "@/components/ui/tabbed-form-shell";
import { NUMERIC_DATE } from "@/lib/formats";
import { saveBooking, type Booking, updateBooking } from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { formatISO } from "date-fns";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { sanitizeEmail, sanitizeText } from "@/lib/sanitize";
import { bookingSchema, validateInput } from "@/lib/validation";
import { useOrganizationCurrency } from "@/hooks/use-organization-currency";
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
  onUpdate: () => void;
}

const BookingDialog = ({
  open,
  onClose,
  booking,
  onUpdate,
}: BookingDialogProps) => {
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
  const [environmentTax, setEnvironmentTax] = useState("");
  const [guestServiceFee, setGuestServiceFee] = useState("");
  const [hostServiceFee, setHostServiceFee] = useState("");
  const [grossRevenue, setGrossRevenue] = useState("");
  const [netAmount, setNetAmount] = useState("");
  const [saving, setSaving] = useState(false);

  const { toast } = useToast();
  const { currencyCode: organizationCurrency } = useOrganizationCurrency();

  useEffect(() => {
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
      setEnvironmentTax(booking.environment_tax?.toString() || "");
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
      setEnvironmentTax("");
      setGuestServiceFee("");
      setHostServiceFee("");
      setGrossRevenue("");
      setNetAmount("");
    }
  }, [booking, open, organizationCurrency]);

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
    // Validation
    if (!guestName || !checkInDate || !checkOutDate) {
      toast({
        title: t("Validation error"),
        description: t("Please fill in all required fields"),
        variant: "destructive",
      });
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
        environment_tax: environmentTax ? parseFloat(environmentTax) : 0,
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
        environment_tax: validation.data.environment_tax,
        guest_service_fee: validation.data.guest_service_fee,
        host_service_fee: validation.data.host_service_fee,
        gross_revenue: validation.data.gross_revenue,
        net_amount: validation.data.net_amount,
        booking_date: new Date().toISOString().split("T")[0],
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
          ? `${t("The booking has been updated successfully.")} ${t("Customer, catalog, and sales records will sync automatically.")}`
          : `${t("The booking has been saved successfully.")} ${t("Customer, catalog, and sales records will sync automatically.")}`,
      });

      onUpdate();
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
    <Dialog
      open={open}
      onOpenChange={onClose}
    >
      <FormDialogShell
        module="accommodation"
        contentClassName="max-w-3xl"
        title={booking ? t("Edit Booking") : t("Add Booking")}
      >

        <TabbedFormShell
          defaultValue="guest"
          listClassName="grid w-full grid-cols-1 sm:grid-cols-3"
          triggers={
            <>
              <TabsTrigger value="guest"><User />{t("Guest")}</TabsTrigger>
              <TabsTrigger value="reservation"><CalendarGlyph />{t("Reservation")}</TabsTrigger>
              <TabsTrigger value="listing"><Home />{t("Listing")}</TabsTrigger>
            </>
          }
        >
          {/* Guest Tab */}
          <TabbedFormContent
            value="guest"
            className="space-y-4"
          >
            <div className="grid gap-4">
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="guestName">
                    {t("Guest Name")} <span className="korvin-dialog-required">*</span>
                  </FieldLabel>
                  <Input
                    id="guestName"
                    value={guestName}
                    onChange={(e) => setGuestName(e.target.value)}
                    placeholder={t("Enter guest name")}
                    maxLength={200}
                    required
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="guestEmail">{t("Guest Email")}</FieldLabel>
                  <Input
                    id="guestEmail"
                    type="email"
                    value={guestEmail}
                    onChange={(e) => setGuestEmail(e.target.value)}
                    placeholder={t("Enter guest email")}
                    maxLength={255}
                  />
                </Field>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="guestPhone">{t("Guest Phone")}</FieldLabel>
                  <PhoneInput
                    id="guestPhone"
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
                  <FieldLabel htmlFor="guestCountry">{t("Guest Country")}</FieldLabel>
                  <CountryDropdown
                    id="guestCountry"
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
                <FieldLabel htmlFor="guestTaxId">{t("Guest Tax ID")}</FieldLabel>
                <Input
                  id="guestTaxId"
                  value={guestTaxId}
                  onChange={(e) => setGuestTaxId(e.target.value)}
                  placeholder={t("Enter guest tax ID (default: 000000000)")}
                  maxLength={30}
                />
              </Field>
            </div>
          </TabbedFormContent>

          {/* Reservation Tab */}
          <TabbedFormContent
            value="reservation"
            className="space-y-4"
          >
            <div className="grid gap-4">
              <div className="grid gap-4 md:grid-cols-3">
                <DatePickerField
                  label={t("Check-in")}
                  required
                  value={checkInDate}
                  onChange={setCheckInDate}
                  displayFormat={NUMERIC_DATE}
                />

                <DatePickerField
                  label={t("Check-out")}
                  required
                  value={checkOutDate}
                  onChange={setCheckOutDate}
                  displayFormat={NUMERIC_DATE}
                />

                <Field>
                  <FieldLabel htmlFor="numNights">{t("Nights")}</FieldLabel>
                  <Input
                    id="numNights"
                    type="number"
                    min="1"
                    max="3650"
                    step="1"
                    value={numNights}
                    onChange={(e) => setNumNights(e.target.value)}
                    placeholder={t("Enter number of nights")}
                  />
                </Field>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="numGuests">{t("Number of Guests")}</FieldLabel>
                  <Input
                    id="numGuests"
                    type="number"
                    min="1"
                    max="100"
                    step="1"
                    value={numGuests}
                    onChange={(e) => setNumGuests(e.target.value)}
                    placeholder={t("Enter number of guests")}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="currency">{t("Currency")}</FieldLabel>
                  <CurrencySelect
                    value={currency ?? undefined}
                    onValueChange={setCurrency}
                    id="currency"
                  />
                </Field>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="totalPrice">{t("Total Paid by Guest")}</FieldLabel>
                  <MoneyInput
                    id="totalPrice"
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
                  <FieldLabel htmlFor="environmentTax">{t("Environment Tax")}</FieldLabel>
                  <MoneyInput
                    id="environmentTax"
                    currencyCode={currency}
                    min="0"
                    max="99999999.99"
                    step="0.01"
                    value={environmentTax}
                    onChange={(e) => setEnvironmentTax(e.target.value)}
                    placeholder={t("Enter environment tax")}
                  />
                </Field>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="guestServiceFee">
                    {t("Guest Service Fee")}
                  </FieldLabel>
                  <MoneyInput
                    id="guestServiceFee"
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
                  <FieldLabel htmlFor="hostServiceFee">{t("Host Service Fee")}</FieldLabel>
                  <MoneyInput
                    id="hostServiceFee"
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

              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="grossRevenue">{t("Gross Revenue")}</FieldLabel>
                  <MoneyInput
                    id="grossRevenue"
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
                  <FieldLabel htmlFor="netAmount">{t("Host Earnings")}</FieldLabel>
                  <MoneyInput
                    id="netAmount"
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
            </div>
          </TabbedFormContent>

          {/* Listing Tab */}
          <TabbedFormContent
            value="listing"
            className="space-y-4"
          >
            <div className="grid gap-4">
              <div className="grid gap-4 md:grid-cols-2">
                <Field>
                  <FieldLabel htmlFor="propertyName">{t("Listing Name")}</FieldLabel>
                  <Input
                    id="propertyName"
                    value={propertyName}
                    onChange={(e) => setPropertyName(e.target.value)}
                    placeholder={t("Enter listing name")}
                    maxLength={200}
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor="platform">{t("Platform")}</FieldLabel>
                  <Select
                    value={platform}
                    onValueChange={setPlatform}
                  >
                    <SelectTrigger id="platform">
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
                <FieldLabel htmlFor="bookingId">{t("Booking ID")}</FieldLabel>
                <Input
                  id="bookingId"
                  value={platformBookingId}
                  onChange={(e) => setPlatformBookingId(e.target.value)}
                  placeholder={t("Enter booking ID")}
                  maxLength={100}
                />
              </Field>
            </div>
          </TabbedFormContent>
        </TabbedFormShell>

        <FormDialogFooter>
          <Button
            variant="outline"
            onClick={onClose}
            disabled={saving}
          >
            <X />
            {t("Cancel")}
          </Button>
          <Button onClick={handleSave} disabled={saving}>
            {booking ? <Save /> : <Plus />}
            {saving
              ? t("Saving...")
              : booking
                ? t("Update Booking")
                : t("Add Booking")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
    </Dialog>
  );
};

export default BookingDialog;
