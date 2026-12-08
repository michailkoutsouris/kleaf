import { useState, type ReactNode } from "react";
import { PencilIcon, TrashIcon, UserIcon } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { t } from "@/lib/i18n";
import { type LocalAvatarKind, useLocalAvatarUrl } from "@/lib/local-media";

interface ProfileAvatarButtonProps {
  imageUrl?: string | null;
  name: string;
  /** Initials, or a type's icon (sized here). */
  fallback: ReactNode;
  localImage?: {
    kind: LocalAvatarKind;
    id: string;
  };
  onUpdate?: () => void | Promise<void>;
  onRemove?: () => void | Promise<void>;
  ariaLabel: string;
}

/** A record's round picture on its detail page: a menu to update or remove it when the caller allows. */
export function ProfileAvatarButton({
  imageUrl,
  name,
  fallback,
  localImage,
  onUpdate,
  onRemove,
  ariaLabel,
}: ProfileAvatarButtonProps) {
  const [confirmRemoval, setConfirmRemoval] = useState(false);
  const [removing, setRemoving] = useState(false);
  const resolvedImageUrl = useLocalAvatarUrl(
    localImage?.kind ?? "profile",
    localImage?.id,
    imageUrl,
  );
  const avatarMode = resolvedImageUrl ? "image" : "fallback";
  const avatar = (
    <Avatar key={avatarMode} className="h-full w-full">
      <AvatarImage
        src={resolvedImageUrl ?? undefined}
        alt={name}
        referrerPolicy="no-referrer"
      />
      <AvatarFallback className="text-sm font-semibold [&_svg]:size-6">
        {fallback || <UserIcon />}
      </AvatarFallback>
    </Avatar>
  );
  const surfaceClassName =
    "group relative aspect-square size-14 shrink-0 rounded-full border-hairline border-border bg-secondary p-0 text-muted-foreground";
  const canManageAvatar = Boolean(onUpdate || onRemove);
  const hasImage = Boolean(resolvedImageUrl);

  if (!canManageAvatar) {
    return <span className={surfaceClassName}>{avatar}</span>;
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {/* The picture is the whole control; on hover, focus or while its menu is open a pencil shows over it. */}
          <button type="button" aria-label={ariaLabel} className={surfaceClassName}>
            {avatar}
            <span className="absolute inset-0 grid place-items-center rounded-full bg-background/70 text-foreground opacity-0 transition-opacity duration-fast ease-kleaf group-hover:opacity-100 group-focus-visible:opacity-100 group-data-[state=open]:opacity-100">
              <PencilIcon className="size-6" aria-hidden="true" />
            </span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" side="bottom">
          <DropdownMenuItem
            disabled={!onUpdate}
            onClick={() => {
              void onUpdate?.();
            }}
          >
            <PencilIcon />
            {t("Update")}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!onRemove || !hasImage}
            onSelect={() => setConfirmRemoval(true)}
            variant="danger"
          >
            <TrashIcon />
            {t("Remove")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteConfirmDialog
        open={confirmRemoval}
        title={t("Remove profile photo?")}
        description={t("This action cannot be undone.")}
        holdLabel={t("Hold to remove photo")}
        isLoading={removing}
        onCancel={() => {
          if (!removing) setConfirmRemoval(false);
        }}
        onConfirm={async () => {
          setRemoving(true);
          try {
            await onRemove?.();
            setConfirmRemoval(false);
          } finally {
            setRemoving(false);
          }
        }}
      />
    </>
  );
}
