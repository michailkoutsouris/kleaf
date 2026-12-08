import { useState, type ReactNode } from "react";
import { PencilIcon, TrashIcon, UserIcon } from "@/components/ui/phosphor-icons";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { t } from "@/lib/i18n";
import { type LocalAvatarKind, useLocalAvatarUrl } from "@/lib/local-media";
import { cn } from "@/lib/utils";

interface ProfileAvatarButtonProps {
  imageUrl?: string | null;
  name: string;
  fallback: ReactNode;
  localImage?: {
    kind: LocalAvatarKind;
    id: string;
  };
  onUpdate?: () => void | Promise<void>;
  onRemove?: () => void | Promise<void>;
  className?: string;
  ariaLabel: string;
  shape?: "circle" | "square";
}

export function ProfileAvatarButton({
  imageUrl,
  name,
  fallback,
  localImage,
  onUpdate,
  onRemove,
  className,
  ariaLabel,
  shape = "circle",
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
    <Avatar
      key={avatarMode}
      className={cn(
        "h-full w-full",
        shape === "square" ? "rounded-md" : "rounded-full",
      )}
    >
      <AvatarImage
        src={resolvedImageUrl ?? undefined}
        alt={name}
        referrerPolicy="no-referrer"
      />
      <AvatarFallback
        className={cn(
          "text-sm font-semibold [&_svg]:!size-6",
          shape === "square" && "[&_svg]:!size-8",
          shape === "square" ? "rounded-md" : "rounded-full",
        )}
      >
        {fallback || <UserIcon className="h-5 w-5" />}
      </AvatarFallback>
    </Avatar>
  );
  const surfaceClassName = cn(
    "relative aspect-square h-14 w-14 border border-border bg-secondary p-0 text-muted-foreground",
    shape === "square" ? "rounded-md" : "rounded-full",
    className,
  );
  const canManageAvatar = Boolean(onUpdate || onRemove);
  const hasImage = Boolean(resolvedImageUrl);

  if (!canManageAvatar) {
    return <span className={surfaceClassName}>{avatar}</span>;
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={ariaLabel}
            className={cn(
              "group hover:bg-fill-hover data-[state=open]:bg-fill-selected",
              surfaceClassName,
            )}
          >
            {avatar}
            <span
              className={cn(
                "absolute inset-0 grid place-items-center bg-background/0 text-foreground opacity-0 transition-opacity group-hover:bg-background/70 group-hover:opacity-100 group-focus-visible:bg-background/70 group-focus-visible:opacity-100",
                shape === "square" ? "rounded-md" : "rounded-full",
              )}
            >
              <PencilIcon className="!h-6 !w-6" aria-hidden="true" />
            </span>
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" side="bottom">
          <DropdownMenuItem
            disabled={!onUpdate}
            onClick={() => {
              void onUpdate?.();
            }}
          >
            <PencilIcon className="h-4 w-4" />
            {t("Update")}
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!onRemove || !hasImage}
            onSelect={() => setConfirmRemoval(true)}
            className="text-destructive focus:bg-destructive/10 focus:text-destructive"
          >
            <TrashIcon className="h-4 w-4" />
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
