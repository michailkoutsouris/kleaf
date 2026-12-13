import type { ComponentType, ReactNode } from "react";
import { useNavigate } from "react-router-dom";

import { RecordPhoto } from "@/components/profile-avatar/RecordPhoto";
import { ServicePageShell, type PageRead } from "@/components/ServicePageShell";
import { Button } from "@/components/ui/button";
import { Breadcrumbs } from "@/components/ui/page-header";
import { ArrowLeftIcon, FileMagnifyingGlassIcon, PencilIcon } from "@/components/ui/phosphor-icons";
import { avatarFallback, RecordAvatar } from "@/components/ui/record";
import { ZeroState } from "@/components/ui/state";
import { useSetPageActions } from "@/context/PageActionsContext";
import { t } from "@/lib/i18n";
import { MODULES, type ModuleId } from "@/lib/modules";
import { DETAIL_NOT_FOUND, RECORD_WORDING, type DetailKind } from "@/lib/record-wording";

interface RecordDetailMedia {
  id?: string;
  name: string;
  imageUrl?: string | null;
  icon?: ComponentType<{ className?: string }> | null;
  /** When provided alongside `id`, renders an editable RecordPhoto; otherwise a large RecordAvatar. */
  save?: (image: Blob | null) => Promise<void>;
}

interface RecordDetailShellProps {
  module: ModuleId;
  kind: DetailKind;
  /** False when the URL has no usable record id: skips reads and shows the not-found state at once. */
  hasId: boolean;
  /** True once the record itself is loaded and present. */
  found: boolean;
  /** True once the page has enough data to conclude the record does not exist. */
  resolved: boolean;
  recordTitle?: string;
  media?: RecordDetailMedia;
  badge?: ReactNode;
  description?: ReactNode;
  metrics?: ReactNode;
  reads?: readonly PageRead[];
  onEdit?: () => void;
  children?: ReactNode;
}

/**
 * THE detail page scaffold for a customer, supplier or vehicle: builds its
 * registry breadcrumbs, registers the RECORD_WORDING Edit page action, renders
 * its identity avatar or editable RecordPhoto, and shows one unified not-found
 * state worded from `kind` when the id is missing or resolved to nothing.
 */
export function RecordDetailShell({
  module,
  kind,
  hasId,
  found,
  resolved,
  recordTitle,
  media,
  badge,
  description,
  metrics,
  reads = [],
  onEdit,
  children,
}: RecordDetailShellProps) {
  const navigate = useNavigate();
  const mod = MODULES[module];

  useSetPageActions(
    found && onEdit ? (
      <Button onClick={onEdit}>
        <PencilIcon />
        {t(RECORD_WORDING[kind].edit)}
      </Button>
    ) : null,
  );

  // Two levels (DESIGN.md, "Detail page"): the module, then the record.
  const breadcrumbs = (
    <Breadcrumbs
      items={[
        { label: t(mod.label), to: mod.path },
        ...(found && recordTitle ? [{ label: recordTitle }] : []),
      ]}
    />
  );

  const notFoundCopy = DETAIL_NOT_FOUND[kind];
  const notFound = (
    <ZeroState
      icon={<FileMagnifyingGlassIcon />}
      title={t(notFoundCopy.title)}
      description={t(notFoundCopy.description)}
      action={
        <Button onClick={() => navigate(mod.path)}>
          <ArrowLeftIcon />
          {t(notFoundCopy.back)}
        </Button>
      }
    />
  );

  const resolvedMedia =
    found && media ? (
      media.save && media.id ? (
        <RecordPhoto
          id={media.id}
          name={media.name}
          imageUrl={media.imageUrl}
          fallback={avatarFallback(media.name, media.icon)}
          save={media.save}
        />
      ) : (
        <RecordAvatar size="lg" src={media.imageUrl} name={media.name} icon={media.icon} />
      )
    ) : undefined;

  return (
    <ServicePageShell
      breadcrumbs={breadcrumbs}
      media={resolvedMedia}
      title={found && recordTitle ? recordTitle : t(mod.label)}
      badge={found ? badge : undefined}
      description={found ? description : undefined}
      reads={hasId ? reads : []}
      metrics={found ? metrics : undefined}
    >
      {found ? (
        <div className="flex flex-col gap-[var(--section-gap)]">{children}</div>
      ) : !hasId || resolved ? (
        notFound
      ) : null}
    </ServicePageShell>
  );
}
