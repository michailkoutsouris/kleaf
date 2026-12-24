import { useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Field, FieldHint, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InsetList, ListRow } from "@/components/ui/list";
import { locationLabel } from "@/features/locations/location-picker";
import { labelValue, t } from "@/lib/i18n";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { toast } from "@/lib/toast";
import { INVENTORY_ITEM_MAX } from "@/shared/field-limits";
import BarcodeScanButton from "./BarcodeScanButton";
import { sameBarcode } from "./barcode";

/** What a scan can find: an item, a product or an order's line. */
interface ScanItem {
  id: string;
  name: string;
  barcode?: string | null;
  locationId?: string | null;
  /** Tells it from another with the same barcode, beside its location. */
  detail?: string | null;
}

interface ScanFieldProps {
  items: readonly ScanItem[];
  onScan: (id: string) => void;
  /** Says that nothing here has `code`. */
  notFound: (code: string) => string;
  hint?: string;
  className?: string;
}

/**
 * THE field a barcode is scanned into to act on what has it: a scanner types
 * the code and ends with Enter, a person types it, or the camera reads it. The
 * cursor stays here for the next scan, so that none lands in a quantity.
 */
export function ScanField({ items, onScan, notFound, hint, className }: ScanFieldProps) {
  const uid = useId();
  const input = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState("");
  // Items with the same barcode: a transfer copies an item, barcode included, to the other location.
  const [choices, setChoices] = useState<ScanItem[]>([]);
  const { data: locations } = useRpcQuery(api.locations.listLocations, {}, { enabled: choices.length > 0 });

  const describe = ({ locationId, detail }: ScanItem) => {
    const location = locations?.find((one) => one.publicId === locationId);
    return [location && locationLabel(location), detail].filter(Boolean).join(" · ");
  };

  const lookUp = (scanned: string) => {
    setCode("");
    setChoices([]);
    if (!scanned.trim()) return;
    const found = items.filter((item) => sameBarcode(item.barcode, scanned));
    if (found.length > 1) setChoices(found);
    else if (found[0]) onScan(found[0].id);
    else {
      toast({
        title: t("Barcode not found"),
        // A scanner types like a US keyboard: with another layout its letters, or its digits, come out as something else.
        description: `${notFound(scanned.trim())} ${t("If the code on the label reads differently, set the scanner to this computer's keyboard language.")}`,
        variant: "destructive",
      });
    }
  };

  const choose = (item: ScanItem) => {
    setChoices([]);
    input.current?.focus();
    onScan(item.id);
  };

  return (
    <Field className={className}>
      <FieldLabel htmlFor={`${uid}-scan`}>{t("Scan or type a barcode")}</FieldLabel>
      <div className="flex gap-2">
        <Input
          ref={input}
          id={`${uid}-scan`}
          value={code}
          onChange={(event) => setCode(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            // Enter ends a scan; it never presses the dialog's save (ui/dialog-keys.ts).
            event.preventDefault();
            lookUp(event.currentTarget.value);
          }}
          autoComplete="off"
          maxLength={INVENTORY_ITEM_MAX.barcode}
          aria-describedby={hint ? `${uid}-hint` : undefined}
          className="flex-1"
        />
        <BarcodeScanButton onScan={lookUp} />
      </div>
      {hint ? <FieldHint id={`${uid}-hint`}>{hint}</FieldHint> : null}
      <div role="status" className="contents">
        {choices.length > 0 ? <FieldHint>{t("Several items have this barcode. Choose one.")}</FieldHint> : null}
      </div>
      {choices.length > 0 ? (
        <InsetList>
          {choices.map((item) => (
            <ListRow
              key={item.id}
              title={item.name}
              description={describe(item)}
              trailing={
                <Button type="button" variant="ghost" size="sm" aria-label={labelValue(t("Choose"), [item.name, describe(item)].filter(Boolean).join(" · "))} onClick={() => choose(item)}>
                  {t("Choose")}
                </Button>
              }
            />
          ))}
        </InsetList>
      ) : null}
    </Field>
  );
}
