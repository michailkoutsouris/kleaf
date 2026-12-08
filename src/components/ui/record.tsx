import type { ComponentType, ReactNode } from "react";

import { LocalAvatarImage } from "@/components/profile-avatar/LocalAvatarImage";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { FactList } from "@/components/ui/page-header";
import { formatAddressDisplay } from "@/shared/address";
import { formatCountryDisplayName } from "@/shared/country";
import { getLanguage, t } from "@/lib/i18n";
import type { LocalAvatarKind } from "@/lib/local-media";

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

/** A record's small picture in a list row, or what stands in for it (see avatarFallback). */
function RecordAvatar({
  kind,
  id,
  src,
  name,
  icon,
}: {
  kind: LocalAvatarKind;
  id: string;
  src?: string | null;
  name: string;
  /** The record's type icon, for anything that is not a person. */
  icon?: IconLike | null;
}) {
  return (
    <Avatar className="kleaf-icon-tile h-6 w-6 rounded-sm">
      <LocalAvatarImage kind={kind} id={id} src={src} alt={name} className="object-cover" />
      <AvatarFallback className="rounded-sm bg-transparent text-micro font-medium [&_svg]:size-3.5">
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
  country,
}: {
  address?: string | null;
  city?: string | null;
  postalCode?: string | null;
  country?: string | null;
}) {
  const countryLabel = formatCountryDisplayName(country, getLanguage());
  // The country is its own fact, so the line stops before it.
  const line = formatAddressDisplay({ address, city, postalCode });
  return (
    <FactList
      items={[
        { label: t("Country"), value: countryLabel || <NotRecorded /> },
        { label: t("Address"), value: line || <NotRecorded /> },
      ]}
    />
  );
}

export { AddressFacts, NotRecorded, RECORD_LINK_CLASS, RecordAvatar, avatarFallback, initialsOf };
