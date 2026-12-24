import { useRef, useState, type ChangeEvent } from "react";

import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { SidecarAction } from "@/components/ui/dialog-sidecar";
import { FieldHint } from "@/components/ui/field";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { IconActionButton } from "@/components/ui/icon-action-button";
import { InsetList, ListRow } from "@/components/ui/list";
import { DownloadIcon, FileTextIcon, PaperclipIcon, PlusIcon, TrashIcon } from "@/components/ui/phosphor-icons";
import { PageSection } from "@/components/ui/section-header";
import { LinesSkeleton } from "@/components/ui/skeleton";
import { EmptyLine, ErrorState } from "@/components/ui/state";
import { useRowDelete } from "@/hooks/use-row-delete";
import { errorToast } from "@/lib/errors";
import { formatDate, formatFileSize, formatNumber, RECORD_DATE } from "@/lib/formats";
import { labelValue, t } from "@/lib/i18n";
import { addRecordFile, deleteRecordFile, RECORD_FILE_ACCEPT, saveRecordFile, type RecordFile } from "@/lib/record-files";
import { RECORD_WORDING } from "@/lib/record-wording";
import { api } from "@/lib/rpc-api";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { toast } from "@/lib/toast";
import { RECORD_FILE_MAX } from "@/shared/field-limits";

const addedAndSize = (file: RecordFile) => `${formatDate(file.createdAt, RECORD_DATE)} · ${formatFileSize(file.size)}`;

const saveCopy = (file: RecordFile) => void saveRecordFile(file).catch((error: unknown) => errorToast(t("Couldn't save the copy"), error));

/**
 * The photos and PDFs of a saved record: the list, and the button that adds to it. Each is added and
 * deleted at once, apart from the record's own save. On a page a card frames the list, and the primary
 * button is the page's own.
 */
function useRecordFiles(recordId: string, { onPage = false } = {}) {
  const { data: files, isError, refetch } = useRpcQuery(api.files.listRecordFiles, { recordId });
  const picker = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);
  const [shown, setShown] = useState<RecordFile | null>(null);
  const removal = useRowDelete<RecordFile>(null, (file) => deleteRecordFile(file.id), {
    rowId: (file) => file.id,
    name: (file) => file.name,
    onDeleted: (file) => toast({ title: t("Deleted"), description: labelValue(t("File"), file.name) }),
  });

  const add = async (event: ChangeEvent<HTMLInputElement>) => {
    const picked = [...(event.target.files ?? [])];
    event.target.value = ""; // the same file can be picked again
    const added: string[] = [];
    setAdding(true);
    for (const file of picked) {
      try {
        added.push((await addRecordFile(recordId, file)).name);
      } catch (error) {
        errorToast(t("Couldn't add {{name}}", { name: file.name }), error);
      }
    }
    setAdding(false);
    if (added.length > 0) {
      toast({ title: t("Created"), description: added.length === 1 ? labelValue(t("File"), added[0]) : labelValue(t("Files"), formatNumber(added.length)) });
    }
  };

  const addButton = (
    <>
      <input ref={picker} type="file" multiple accept={RECORD_FILE_ACCEPT} aria-label={t(RECORD_WORDING.record_file.add)} className="hidden" onChange={(event) => void add(event)} />
      <Button type="button" variant={onPage ? "outline" : "default"} onClick={() => picker.current?.click()} loading={adding}>
        <PlusIcon />
        {t(RECORD_WORDING.record_file.add)}
      </Button>
    </>
  );

  const list = (
    <>
      <div className="space-y-3">
        {files === undefined ? (
          isError ? <ErrorState onRetry={() => void refetch()} /> : <LinesSkeleton controls count={2} />
        ) : files.length === 0 ? (
          <EmptyLine>{t("No files yet.")}</EmptyLine>
        ) : (
          <InsetList bare={onPage}>
            {files.map((file) => (
              <ListRow
                key={file.id}
                leading={
                  file.mimeType === "image/jpeg" ? (
                    <button type="button" aria-label={t("Show {{name}}", { name: file.name })} onClick={() => setShown(file)} className="kleaf-icon-tile size-10 overflow-hidden">
                      {/* A photographed receipt can show an amount: discreet mode blurs it. */}
                      <img src={file.url} alt="" loading="lazy" data-amount="" className="size-full object-cover" />
                    </button>
                  ) : (
                    <span className="kleaf-icon-tile size-10" aria-hidden="true">
                      <FileTextIcon className="size-5" />
                    </span>
                  )
                }
                title={file.name}
                description={addedAndSize(file)}
                trailing={
                  <>
                    <IconActionButton type="button" aria-label={t("Save a copy")} onClick={() => saveCopy(file)}>
                      <DownloadIcon />
                    </IconActionButton>
                    <IconActionButton type="button" tone="danger" aria-label={t(RECORD_WORDING.record_file.delete)} onClick={() => removal.ask(file)}>
                      <TrashIcon />
                    </IconActionButton>
                  </>
                }
              />
            ))}
          </InsetList>
        )}
        <FieldHint>
          {t("Photos are made smaller when they are added, so keep any original you need. A PDF can have up to {{size}} MB.", { size: formatNumber(RECORD_FILE_MAX.megabytes) })}
        </FieldHint>
      </div>
      <FormDialogShell open={shown !== null} onClose={() => setShown(null)} title={shown?.name} description={shown ? addedAndSize(shown) : undefined} size="4xl" allowDismiss showsMoney>
        {shown ? <img src={shown.url} alt={shown.name} className="mx-auto max-h-[70dvh] rounded-md" /> : null}
        <FormDialogFooter cancel="Close">
          <Button type="button" onClick={() => shown && saveCopy(shown)}>
            <DownloadIcon />
            {t("Save a copy")}
          </Button>
        </FormDialogFooter>
      </FormDialogShell>
      <DeleteConfirmDialog
        {...removal.dialogProps}
        entityId={undefined}
        title={t(RECORD_WORDING.record_file.delete)}
        description={t("The file is deleted for good: History can't bring it back. Earlier backups still hold it.")}
      />
    </>
  );

  return { addButton, list };
}

/** A record's files as a section of its page. */
export function FilesSection({ recordId }: { recordId: string }) {
  const { addButton, list } = useRecordFiles(recordId, { onPage: true });
  return (
    <PageSection title={t("Files")} actions={addButton}>
      <Card>
        <CardContent className="pt-4">{list}</CardContent>
      </Card>
    </PageSection>
  );
}

/** A record's files in a dialog, beside the record's own or from its row. */
function FilesDialog({ onClose, recordId }: { onClose: () => void; recordId: string }) {
  const { addButton, list } = useRecordFiles(recordId);
  return (
    <FormDialogShell open onClose={onClose} title={t("Files")} description={recordId} showsMoney>
      {list}
      <FormDialogFooter cancel="Close">{addButton}</FormDialogFooter>
    </FormDialogShell>
  );
}

/** The sidecar Files button of a saved record's dialog (none for a new one). */
export function filesSidecarAction(recordId: string | undefined): SidecarAction[] {
  if (!recordId) return [];
  return [{ id: "files", label: t("Files"), icon: PaperclipIcon, render: ({ close }) => <FilesDialog onClose={close} recordId={recordId} /> }];
}

/** A table row's files button, for a closed record whose dialog no longer opens. */
export function FilesButton({ recordId }: { recordId: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <IconActionButton aria-label={t("Files")} onClick={() => setOpen(true)}>
        <PaperclipIcon />
      </IconActionButton>
      {open ? <FilesDialog onClose={() => setOpen(false)} recordId={recordId} /> : null}
    </>
  );
}
