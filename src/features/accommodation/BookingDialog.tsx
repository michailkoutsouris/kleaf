import { useState, useId } from "react";
import { CurrencyPicker } from "@/components/ui/currency-picker";
import { DatePickerField } from "@/components/ui/date-picker-field";
import { Input, NumberInput } from "@/components/ui/input";
import { CountryPicker } from "@/components/ui/country-picker";
import { PhoneInput } from "@/components/ui/phone-input";
import { Field, FieldError, FieldLabel, FieldRow, FieldSection, FieldWarning, useFormFill } from "@/components/ui/field";
import { useFormErrors } from "@/hooks/use-form-errors";
import { MoneyInput } from "@/components/ui/money-input";
import {
  Select,
  SelectContent,
  SelectOptions,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { BOOKING_PLATFORM, BOOKING_STATUS } from "./booking-ui";
import { DEFAULT_BOOKING_PLATFORM, DEFAULT_BOOKING_STATUS, type BookingPlatform, type BookingStatus } from "@/shared/vocabularies";
import { useBusiness, useBusinessCurrency } from "@/context/BusinessContext";
import { businessToday, dateValueOf, formatDate, NUMERIC_DATE, parseDateValue } from "@/lib/formats";
import { clashList } from "@/lib/double-bookings";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { stayNights } from "@/shared/business-dates";
import { stayClashes } from "@/shared/double-bookings";
import { saveBooking, type Booking, updateBooking } from "./bookings-storage";
import { t } from "@/lib/i18n";
import { FormDialogFooter, FormDialogShell, SaveButton } from "@/components/ui/form-dialog-shell";
import { maxLengths } from "@/lib/validation";
import { bookingSchema } from "./form-schemas";
import { useTouristTaxLabel } from "./use-tourist-tax-label";
import { useSave } from "@/hooks/use-save";
import { recordSavedToast } from "@/lib/record-toasts";
import { dialogWording } from "@/lib/record-wording";

const MAX = maxLengths(bookingSchema);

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
  const form = useFormErrors<"guestName" | "checkInDate" | "checkOutDate">();
  const { fields, errors } = form;
  const [propertyName, setPropertyName] = useState("");
  const [platformBookingId, setPlatformBookingId] = useState("");
  const [platform, setPlatform] = useState<BookingPlatform>(DEFAULT_BOOKING_PLATFORM);
  const [bookingStatus, setBookingStatus] = useState<BookingStatus>(DEFAULT_BOOKING_STATUS);
  const [guestName, setGuestName] = useState("");
  const [guestEmail, setGuestEmail] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [guestCountry, setGuestCountry] = useState("");
  const [guestTaxId, setGuestTaxId] = useState("");
  const [checkInDate, setCheckInDate] = useState("");
  const [checkOutDate, setCheckOutDate] = useState("");
  const [numGuests, setNumGuests] = useState("");
  const [totalPrice, setTotalPrice] = useState("");
  const [currency, setCurrency] = useState<string | null>(null);
  const [touristTax, setTouristTax] = useState("");
  const [guestServiceFee, setGuestServiceFee] = useState("");
  const [hostServiceFee, setHostServiceFee] = useState("");
  const [grossRevenue, setGrossRevenue] = useState("");
  const [netAmount, setNetAmount] = useState("");
  const { saving, save, conflictDialog } = useSave();

  const { currencyCode: businessCurrency } = useBusinessCurrency();
  const touristTaxLabel = useTouristTaxLabel();

  useFormFill(open, [booking?.id, businessCurrency], () => {
    form.reset();
    if (booking) {
      setPropertyName(booking.propertyName || "");
      setPlatformBookingId(booking.platformBookingId || "");
      setPlatform(booking.platform);
      setBookingStatus(booking.bookingStatus);
      setGuestName(booking.guestName || "");
      setGuestEmail(booking.guestEmail || "");
      setGuestPhone(booking.guestPhone || "");
      const countryValue = booking.guestCountry ?? "";
      setGuestCountry(countryValue);
      setGuestTaxId(booking.guestTaxId ?? "");

      setCheckInDate(dateValueOf(booking.checkInDate));
      setCheckOutDate(dateValueOf(booking.checkOutDate));

      setNumGuests(booking.numGuests?.toString() || "");
      setTotalPrice(booking.totalPrice?.toString() || "");
      setCurrency(booking.currency || businessCurrency);
      setTouristTax(booking.touristTax?.toString() || "");
      setGuestServiceFee(booking.guestServiceFee?.toString() || "");
      setHostServiceFee(booking.hostServiceFee?.toString() || "");
      setGrossRevenue(booking.grossRevenue?.toString() || "");
      setNetAmount(booking.netAmount?.toString() || "");
    } else {
      setPropertyName("");
      setPlatformBookingId("");
      setPlatform(DEFAULT_BOOKING_PLATFORM);
      setBookingStatus(DEFAULT_BOOKING_STATUS);
      setGuestName("");
      setGuestEmail("");
      setGuestPhone("");
      setGuestCountry("");
      setGuestTaxId("");
      setCheckInDate("");
      setCheckOutDate("");
      setNumGuests("");
      setTotalPrice("");
      setCurrency(businessCurrency);
      setTouristTax("");
      setGuestServiceFee("");
      setHostServiceFee("");
      setGrossRevenue("");
      setNetAmount("");
    }
  });

  // The nights follow the dates, as the service counts them.
  const nights = parseDateValue(checkInDate) && parseDateValue(checkOutDate) ? String(stayNights(checkInDate, checkOutDate)) : "";

  // Not read while it saves: the stay just saved would show as a clash with itself.
  const { data: bookings } = useRpcQuery(api.bookings.listBookings, {}, { enabled: open && !saving });
  const taken = stayClashes({ id: booking?.id, bookingStatus, propertyName, checkInDate, checkOutDate }, bookings ?? []);
  const stays = clashList(taken, (stay) => `${stay.guestName || stay.id} (${formatDate(stay.checkInDate)} – ${formatDate(stay.checkOutDate)})`);
  const clashId = `${uid}-clash`;
  const clash = taken.length > 0 ? clashId : undefined;

  const handleSave = async () => {
    const data = form.check(bookingSchema, {
        businessCountry: business.countryAlpha2,
        propertyName: propertyName.trim() || undefined,
        platformBookingId: platformBookingId.trim() || undefined,
        platform,
        guestName: guestName.trim(),
        guestEmail: guestEmail.trim().toLowerCase() || undefined,
        guestPhone: guestPhone.trim() || undefined,
        guestCountry: guestCountry.trim() || undefined,
        guestTaxId: guestTaxId.trim() || undefined,
        checkInDate: checkInDate,
        checkOutDate: checkOutDate,
        numGuests: numGuests ? parseInt(numGuests, 10) : undefined,
        totalPrice: totalPrice ? parseFloat(totalPrice) : 0,
        currency: (currency ?? "").trim() || businessCurrency || "",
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
    if (!data) return;

    const payload = {
        platform: data.platform ?? DEFAULT_BOOKING_PLATFORM,
        platformBookingId: data.platformBookingId || "",
        bookingStatus,
        propertyName: data.propertyName,
        guestName: data.guestName,
        guestEmail: data.guestEmail || "",
        guestPhone: data.guestPhone,
        guestCountry: data.guestCountry,
        guestTaxId: data.guestTaxId,
        checkInDate: data.checkInDate,
        checkOutDate: data.checkOutDate,
        numGuests: data.numGuests,
        totalPrice: data.totalPrice,
        currency: data.currency,
        touristTax: data.touristTax,
        guestServiceFee: data.guestServiceFee,
        hostServiceFee: data.hostServiceFee,
        grossRevenue: data.grossRevenue,
        netAmount: data.netAmount,
        // The day it was booked is set once, when it is first saved.
        ...(booking ? {} : { bookingDate: businessToday(timeZone) }),
      } satisfies Partial<Booking>;

      await save(
        async (atVersion) => {
          if (booking) {
            await updateBooking(atVersion != null ? { ...booking, version: atVersion } : booking, payload);
          } else {
            await saveBooking(payload);
          }
          recordSavedToast("booking", { isNew: !booking, name: payload.guestName });
        },
        {
          silent: true,
          onSaved: () => {
            onSaved?.();
            onClose();
          },
          onReload: onClose,
        },
      );
  };

  return (
    <>
    <FormDialogShell showsMoney fields={fields}
      open={open}
      onClose={onClose}
      size="3xl"
      title={dialogWording("booking", !booking).title}
    >

      <div>
        <FieldSection title={t("Guest")}>
            <FieldRow>
              <Field name="guestName">
                <FieldLabel htmlFor={`${uid}-guestName`} required>
                  {t("Guest name")}
                </FieldLabel>
                <Input
                  id={`${uid}-guestName`}
                  value={guestName}
                  onChange={(e) => {
                    setGuestName(e.target.value);
                    form.clear("guestName");
                  }}
                  placeholder={t("Enter guest name")}
                  maxLength={MAX.guestName}
                  aria-required="true"
                  aria-invalid={errors.guestName ? true : undefined}
                  aria-describedby={errors.guestName ? `${uid}-guestName-error` : undefined}
                />
                {errors.guestName ? <FieldError id={`${uid}-guestName-error`}>{errors.guestName}</FieldError> : null}
              </Field>
              <Field>
                <FieldLabel htmlFor={`${uid}-guestEmail`}>{t("Guest email")}</FieldLabel>
                <Input
                  id={`${uid}-guestEmail`}
                  type="email"
                  value={guestEmail}
                  onChange={(e) => setGuestEmail(e.target.value)}
                  placeholder={t("Enter guest email")}
                  maxLength={MAX.guestEmail}
                />
              </Field>
            </FieldRow>

            <FieldRow>
              <Field>
                <FieldLabel htmlFor={`${uid}-guestPhone`}>{t("Guest phone")}</FieldLabel>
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
                label={t("Guest country")}
                value={guestCountry}
                onChange={setGuestCountry}
                clearable
              />
            </FieldRow>

            <Field>
              <FieldLabel htmlFor={`${uid}-guestTaxId`}>{t("Guest tax ID")}</FieldLabel>
              <Input
                id={`${uid}-guestTaxId`}
                value={guestTaxId}
                onChange={(e) => setGuestTaxId(e.target.value)}
                placeholder={t("Enter tax ID")}
                maxLength={MAX.guestTaxId}
              />
            </Field>
        </FieldSection>

        <FieldSection title={t("Reservation")}>
            <FieldRow>
              <DatePickerField
                name="checkInDate"
                label={t("Check-in")}
                required
                error={errors.checkInDate}
                value={checkInDate}
                onChange={(date) => {
                  setCheckInDate(date);
                  form.clear("checkInDate");
                }}
                displayFormat={NUMERIC_DATE}
                aria-describedby={clash}
              />

              <DatePickerField
                name="checkOutDate"
                label={t("Check-out")}
                required
                error={errors.checkOutDate}
                value={checkOutDate}
                onChange={(date) => {
                  setCheckOutDate(date);
                  form.clear("checkOutDate");
                }}
                displayFormat={NUMERIC_DATE}
                aria-describedby={clash}
              />

            </FieldRow>
            {clash ? (
              <FieldWarning id={clashId} role="status">
                {propertyName.trim()
                  ? t("{{property}} is already booked on these nights: {{stays}}.", { property: propertyName.trim(), stays })
                  : t("These nights are already booked: {{stays}}. With more than one place, give each stay its listing name.", { stays })}
              </FieldWarning>
            ) : null}

            <FieldRow>
              <Field>
                <FieldLabel htmlFor={`${uid}-numNights`}>{t("Nights")}</FieldLabel>
                <NumberInput id={`${uid}-numNights`} value={nights} readOnly />
              </Field>

              <Field>
                <FieldLabel htmlFor={`${uid}-numGuests`}>{t("Number of guests")}</FieldLabel>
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
                <FieldLabel htmlFor={`${uid}-totalPrice`}>{t("Total paid by guest")}</FieldLabel>
                <MoneyInput
                  id={`${uid}-totalPrice`}
                  currencyCode={currency}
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
                  value={touristTax}
                  onChange={(e) => setTouristTax(e.target.value)}
                  placeholder={t("Enter the tax for this stay")}
                />
              </Field>
            </FieldRow>

            <FieldRow>
              <Field>
                <FieldLabel htmlFor={`${uid}-guestServiceFee`}>
                  {t("Guest service fee")}
                </FieldLabel>
                <MoneyInput
                  id={`${uid}-guestServiceFee`}
                  currencyCode={currency}
                  value={guestServiceFee}
                  onChange={(e) => setGuestServiceFee(e.target.value)}
                  placeholder={t("Enter guest service fee")}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${uid}-hostServiceFee`}>{t("Host service fee")}</FieldLabel>
                <MoneyInput
                  id={`${uid}-hostServiceFee`}
                  currencyCode={currency}
                  value={hostServiceFee}
                  onChange={(e) => setHostServiceFee(e.target.value)}
                  placeholder={t("Enter host service fee")}
                />
              </Field>
            </FieldRow>

            <FieldRow>
              <Field>
                <FieldLabel htmlFor={`${uid}-grossRevenue`}>{t("Gross revenue")}</FieldLabel>
                <MoneyInput
                  id={`${uid}-grossRevenue`}
                  currencyCode={currency}
                  value={grossRevenue}
                  onChange={(e) => setGrossRevenue(e.target.value)}
                  placeholder={t("Enter gross revenue")}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${uid}-netAmount`}>{t("Host earnings")}</FieldLabel>
                <MoneyInput
                  id={`${uid}-netAmount`}
                  currencyCode={currency}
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
                <FieldLabel htmlFor={`${uid}-propertyName`}>{t("Listing name")}</FieldLabel>
                <Input
                  id={`${uid}-propertyName`}
                  value={propertyName}
                  onChange={(e) => setPropertyName(e.target.value)}
                  placeholder={t("Enter listing name")}
                  maxLength={MAX.propertyName}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor={`${uid}-platform`}>{t("Platform")}</FieldLabel>
                <Select
                  value={platform}
                  onValueChange={(value: BookingPlatform) => setPlatform(value)}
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

            <FieldRow>
            <Field>
              <FieldLabel htmlFor={`${uid}-bookingId`}>{t("Booking ID")}</FieldLabel>
              <Input
                id={`${uid}-bookingId`}
                value={platformBookingId}
                onChange={(e) => setPlatformBookingId(e.target.value)}
                placeholder={t("Enter booking ID")}
                maxLength={MAX.platformBookingId}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor={`${uid}-status`}>{t("Status")}</FieldLabel>
              <Select value={bookingStatus} onValueChange={(value: BookingStatus) => setBookingStatus(value)}>
                <SelectTrigger id={`${uid}-status`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectOptions options={BOOKING_STATUS.options()} />
                </SelectContent>
              </Select>
            </Field>
            </FieldRow>
        </FieldSection>

        <FormDialogFooter cancel="Cancel" busy={saving}>
          <SaveButton isNew={!booking} onClick={() => void handleSave()} loading={saving}>
            {dialogWording("booking", !booking).save}
          </SaveButton>
        </FormDialogFooter>
      </div>
    </FormDialogShell>
    {conflictDialog}
    </>
  );
};

export default BookingDialog;
