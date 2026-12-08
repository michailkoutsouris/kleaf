import { useEffect, useState, type ReactNode } from "react";

import { ProfileAvatarButton } from "@/components/profile-avatar/ProfileAvatarButton";
import { ProfileAvatarEditorDialog } from "@/components/profile-avatar/ProfileAvatarEditorDialog";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import type { LocalAvatarKind } from "@/lib/local-media";

/**
 * A record's photo on its detail page (a customer, a supplier): the round
 * picture, its update/remove menu and the editor. It shows the new picture
 * at once, until the record reloads with it.
 */
export function RecordPhoto({
  kind,
  id,
  name,
  imageUrl,
  fallback,
  save,
}: {
  kind: LocalAvatarKind;
  id: string;
  name: string;
  /** The picture the record was loaded with. */
  imageUrl?: string | null;
  /** Initials, or the record type's icon (see `avatarFallback`). */
  fallback: ReactNode;
  /** Stores a new picture, or removes it when given null. */
  save: (image: Blob | null) => Promise<void>;
}) {
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  // undefined: show the record's own picture; null: removed; a string: just saved.
  const [override, setOverride] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    setOverride(undefined);
  }, [id, imageUrl]);

  const remove = async () => {
    try {
      await save(null);
      setOverride(null);
      toast({ title: t("Avatar removed"), description: t("The profile photo has been removed.") });
    } catch (error) {
      toast({
        title: t("Couldn't save changes"),
        description: error instanceof Error ? t(error.message) : t("The profile photo could not be removed."),
        variant: "destructive",
      });
    }
  };

  return (
    <>
      <ProfileAvatarButton
        imageUrl={override !== undefined ? override : imageUrl}
        name={name}
        fallback={fallback}
        localImage={{ kind, id }}
        onUpdate={() => setEditing(true)}
        onRemove={remove}
        ariaLabel={t("Change profile photo")}
      />
      <ProfileAvatarEditorDialog
        open={editing}
        onClose={() => setEditing(false)}
        title={t("Profile photo")}
        localImage={{ kind, id }}
        onSave={async (image, localImageUrl) => {
          await save(image);
          setOverride(localImageUrl);
        }}
      />
    </>
  );
}
