import { AvatarImage } from "@/components/ui/avatar";
import { type LocalAvatarKind, useLocalAvatarUrl } from "@/lib/local-media";

interface LocalAvatarImageProps {
  kind: LocalAvatarKind;
  id: string;
  src?: string | null;
  alt: string;
  className?: string;
}

export function LocalAvatarImage({
  kind,
  id,
  src,
  alt,
  className,
}: LocalAvatarImageProps) {
  const resolvedSrc = useLocalAvatarUrl(kind, id, src);

  return (
    <AvatarImage
      src={resolvedSrc ?? undefined}
      alt={alt}
      className={className}
      referrerPolicy="no-referrer"
    />
  );
}
