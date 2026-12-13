import type { ComponentType, ReactNode } from "react";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DataTableContactLink } from "@/components/ui/data-table-content";
import { FactList, type Fact } from "@/components/ui/page-header";
import { formatAddress, type Address } from "@/shared/address";
import { formatCountryDisplayName } from "@/shared/country";
import { t, useLanguage } from "@/lib/i18n";

/* ── A record's identity: a customer, a supplier, a vehicle ────────────
   The same pieces wherever the record shows: its picture (or what stands
   in for it), the empty value, and its address. */

/** Up to two initials of a name, upper case; "" when there is no name. */
function initialsOf(name: string | null | undefined): string {
  return (name ?? "")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]!.toUpperCase())
    .join("");
}

type IconLike = ComponentType<{ className?: string }>;

/**
 * What stands in for a record's picture: a person's initials, anything
 * else its type's icon (a business, a kind of supplier). One rule for the
 * list's tile and the detail page's avatar.
 */
function avatarFallback(name: string | null | undefined, icon?: IconLike | null): ReactNode {
  const Icon = icon;
  return Icon ? <Icon /> : initialsOf(name);
}

/** A record's picture in a list row ("sm") or a detail page header without an editable photo ("lg"). */
function RecordAvatar({
  src,
  name,
  icon,
  size = "sm",
}: {
  src?: string | null;
  name: string;
  /** The record's type icon, for anything that is not a person. */
  icon?: IconLike | null;
  size?: "sm" | "lg";
}) {
  return (
    <Avatar className={size === "lg" ? "kleaf-icon-tile size-14 rounded-full" : "kleaf-icon-tile h-6 w-6 rounded-sm"}>
      <AvatarImage src={src ?? undefined} alt={name} className="object-cover" />
      <AvatarFallback
        className={
          size === "lg"
            ? "rounded-full bg-transparent text-sm font-semibold [&_svg]:size-6"
            : "rounded-sm bg-transparent text-micro font-medium [&_svg]:size-3.5"
        }
      >
        {avatarFallback(name, icon)}
      </AvatarFallback>
    </Avatar>
  );
}

/** A link inside a record's facts (an email, the owner's page): accent text, underlined on hover. */
const RECORD_LINK_CLASS = "text-accent-text hover:underline";

/** A fact that was never filled in. */
function NotRecorded() {
  return <span className="font-normal text-muted-foreground">{t("Not recorded")}</span>;
}

/** A record's address as two facts, its country and the rest. Nothing is looked up online. */
function AddressFacts({
  address,
  city,
  postalCode,
  region,
  country,
}: Address) {
  const countryLabel = formatCountryDisplayName(country, useLanguage());
  // The country is its own fact, so the line stops before it.
  const line = formatAddress({ address, city, postalCode, region });
  return (
    <FactList
      items={[
        { label: t("Country"), value: countryLabel || <NotRecorded /> },
        { label: t("Address"), value: line || <NotRecorded /> },
      ]}
    />
  );
}

/** A record's contact details card: clickable email and phone links, plus any extra facts for that kind. */
function ContactCard({
  email,
  phone,
  emailExtra,
  phoneExtra,
  extra = [],
}: {
  email?: string | null;
  phone?: string | null;
  emailExtra?: ReactNode;
  phoneExtra?: ReactNode;
  extra?: Fact[];
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("Contact details")}</CardTitle>
      </CardHeader>
      <CardContent>
        <FactList
          items={[
            {
              label: t("Email"),
              value: (
                <>
                  <span className="min-w-0 [overflow-wrap:anywhere]">
                    {email ? <DataTableContactLink kind="email" value={email} /> : <NotRecorded />}
                  </span>
                  {emailExtra}
                </>
              ),
            },
            {
              label: t("Phone"),
              value: (
                <>
                  <span>
                    {phone ? <DataTableContactLink kind="phone" value={phone} /> : <NotRecorded />}
                  </span>
                  {phoneExtra}
                </>
              ),
            },
            ...extra,
          ]}
        />
      </CardContent>
    </Card>
  );
}

/** A record's address card: country and formatted street line as text, never an outside map lookup. */
function AddressCard(address: Address) {
  return (
    <Card className="flex flex-col">
      <CardHeader>
        <CardTitle>{t("Address details")}</CardTitle>
      </CardHeader>
      <CardContent>
        <AddressFacts {...address} />
      </CardContent>
    </Card>
  );
}

export { AddressCard, AddressFacts, ContactCard, NotRecorded, RECORD_LINK_CLASS, RecordAvatar, avatarFallback, initialsOf };
