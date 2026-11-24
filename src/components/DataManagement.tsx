import { useRef, useState } from "react";
import {
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from "@/components/ui/settings-panel";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import {
  analyzeImport,
  applyImport,
  createBackupBlob,
  deleteAllData,
  deleteOrganizationAndData,
  exportData,
  generateBackupFilename,
  importData,
  type BackupData,
  type ImportAnalysis,
  type ImportConflict,
  type ImportDecision,
  type ImportDecisionMap,
} from "@/lib/backup";
import {
  AlertCircle,
  ArrowLeft,
  Download,
  Loader2,
  Trash2,
  Upload,
  X,
  Check,
} from "@/components/ui/phosphor-icons";
import { Checkbox } from "@/components/ui/checkbox";
import { EmptyState } from "@/components/ui/state";
import { SettingsButtonContent } from "@/components/settings/SettingsButtonContent";
import { cn } from "@/lib/utils";
import { useUniversalLoader } from "@/context/UniversalLoaderContext";

const MAX_BACKUP_BYTES = 60 * 1024 * 1024;
const MIN_PASSWORD = 6;

// Meta/id columns excluded when diffing two conflicting rows.
const DIFF_IGNORE = new Set([
  "id",
  "public_id",
  "organization_id",
  "store_id",
  "created_at",
  "updated_at",
  "sync_id",
  "version",
  "created_by_user_id",
  "updated_by_user_id",
  "deleted_at",
  "deleted_by_user_id",
]);
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const humanizeField = (key: string) =>
  key.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());

const formatValue = (value: unknown): string => {
  if (value === null || value === undefined || value === "") return "—";
  const str = typeof value === "object" ? JSON.stringify(value) : String(value);
  return str.length > 44 ? `${str.slice(0, 44)}…` : str;
};

interface FieldDiff {
  field: string;
  label: string;
  existing: string;
  imported: string;
}

/** Business fields that differ between the existing row and the imported one. */
const conflictDiff = (
  existing: Record<string, unknown>,
  imported: Record<string, unknown>,
): FieldDiff[] => {
  const diffs: FieldDiff[] = [];
  for (const key of new Set([
    ...Object.keys(existing),
    ...Object.keys(imported),
  ])) {
    if (DIFF_IGNORE.has(key)) continue;
    const a = existing[key];
    const b = imported[key];
    // skip internal-id refs (UUIDs)
    if (typeof a === "string" && UUID_RE.test(a)) continue;
    if (typeof b === "string" && UUID_RE.test(b)) continue;
    const sa =
      a == null ? "" : typeof a === "object" ? JSON.stringify(a) : String(a);
    const sb =
      b == null ? "" : typeof b === "object" ? JSON.stringify(b) : String(b);
    if (sa === sb) continue;
    diffs.push({
      field: key,
      label: humanizeField(key),
      existing: formatValue(a),
      imported: formatValue(b),
    });
  }
  return diffs;
};

const ConflictRow = ({
  conflict,
  value,
  onChange,
}: {
  conflict: ImportConflict;
  value: ImportDecision;
  onChange: (value: ImportDecision) => void;
}) => {
  const diffs = conflictDiff(conflict.existing, conflict.incoming).slice(0, 6);
  return (
    <div className="space-y-2.5 rounded-md border border-border bg-card p-3">
      <div className="min-w-0">
        <p className="truncate text-sm font-medium">{conflict.label}</p>
        <p className="truncate text-xs text-muted-foreground">
          {conflict.publicId}
        </p>
      </div>
      {diffs.length > 0 ? (
        <div className="space-y-1 rounded-md bg-secondary/40 px-2.5 py-2 text-xs">
          {diffs.map((d) => (
            <div
              key={d.field}
              className="flex flex-wrap items-baseline gap-x-1.5"
            >
              <span className="font-medium text-foreground">{d.label}:</span>
              <span className="text-muted-foreground line-through">
                {d.existing}
              </span>
              <span className="text-muted-foreground">→</span>
              <span className="text-foreground">{d.imported}</span>
            </div>
          ))}
        </div>
      ) : null}
      <Select
        value={value}
        onValueChange={(v) => onChange(v as ImportDecision)}
      >
        <SelectTrigger className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="existing">{t("Keep existing")}</SelectItem>
          <SelectItem value="imported">{t("Use imported")}</SelectItem>
          <SelectItem value="both">{t("Keep both")}</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
};

const downloadBlob = (blob: Blob, filename: string) => {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const DataManagement = () => {
  const { toast } = useToast();
  const { reloadWithLoader } = useUniversalLoader();

  // Export (password-protected)
  const [exportOpen, setExportOpen] = useState(false);
  const [exportPassword, setExportPassword] = useState("");
  const [exportConfirm, setExportConfirm] = useState("");
  const [isExporting, setIsExporting] = useState(false);

  // Import (decrypt → analyze → resolve conflicts → apply)
  const [importOpen, setImportOpen] = useState(false);
  const [importPassword, setImportPassword] = useState("");
  const [importFile, setImportFile] = useState<File | null>(null);
  const [analysis, setAnalysis] = useState<ImportAnalysis | null>(null);
  const [backup, setBackup] = useState<BackupData | null>(null);
  const [decisions, setDecisions] = useState<ImportDecisionMap>({});
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Destructive
  const [isDeleting, setIsDeleting] = useState(false);
  const [isDeletingOrganization, setIsDeletingOrganization] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [deleteOrganizationConfirmOpen, setDeleteOrganizationConfirmOpen] =
    useState(false);
  const [understoodWarning, setUnderstoodWarning] = useState(false);
  const [understoodOrganizationWarning, setUnderstoodOrganizationWarning] =
    useState(false);

  /* ── Export ──────────────────────────────────────────────────────────── */
  const resetExport = () => {
    setExportPassword("");
    setExportConfirm("");
  };
  const handleExport = async () => {
    if (exportPassword.length < MIN_PASSWORD) {
      toast({
        title: t("Password too short"),
        description: t("Use at least 6 characters"),
        variant: "destructive",
      });
      return;
    }
    if (exportPassword !== exportConfirm) {
      toast({
        title: t("Passwords don't match"),
        variant: "destructive",
      });
      return;
    }
    setIsExporting(true);
    try {
      const data = await exportData(exportPassword);
      downloadBlob(createBackupBlob(data), generateBackupFilename());
      toast({
        title: t("Data exported successfully"),
        description: t(
          "Your encrypted backup file (.lmkorvin) has been downloaded. Keep the password safe — it can't be recovered.",
        ),
      });
      setExportOpen(false);
      resetExport();
    } catch (error) {
      toast({
        title: t("Failed to export data"),
        description: (error as Error).message,
        variant: "destructive",
      });
    } finally {
      setIsExporting(false);
    }
  };

  /* ── Import ──────────────────────────────────────────────────────────── */
  const resetImport = () => {
    setImportPassword("");
    setImportFile(null);
    setAnalysis(null);
    setBackup(null);
    setDecisions({});
    if (fileInputRef.current) fileInputRef.current.value = "";
  };

  const handleAnalyze = async () => {
    if (!importFile) {
      toast({ title: t("Select a backup file"), variant: "destructive" });
      return;
    }
    if (importFile.size > MAX_BACKUP_BYTES) {
      toast({ title: t("File too large"), variant: "destructive" });
      return;
    }
    if (!importPassword) {
      toast({
        title: t("Enter the backup's password"),
        variant: "destructive",
      });
      return;
    }
    setIsAnalyzing(true);
    try {
      const decoded = await importData(
        await importFile.arrayBuffer(),
        importPassword,
      );
      const result = await analyzeImport(decoded);
      // Default every conflict to "keep existing" (the safe choice).
      const defaults: ImportDecisionMap = {};
      for (const c of result.conflicts) {
        (defaults[c.table] ??= {})[c.publicId] = "existing";
      }
      setBackup(decoded);
      setAnalysis(result);
      setDecisions(defaults);
    } catch (error) {
      toast({
        title: t("Couldn't read backup"),
        description: (error as Error).message,
        variant: "destructive",
      });
    } finally {
      setIsAnalyzing(false);
    }
  };

  const setDecision = (
    table: string,
    publicId: string,
    value: ImportDecision,
  ) =>
    setDecisions((prev) => ({
      ...prev,
      [table]: { ...(prev[table] ?? {}), [publicId]: value },
    }));

  const setAllDecisions = (value: ImportDecision) => {
    if (!analysis) return;
    const next: ImportDecisionMap = {};
    for (const c of analysis.conflicts)
      (next[c.table] ??= {})[c.publicId] = value;
    setDecisions(next);
  };

  const handleApplyImport = async () => {
    if (!backup) return;
    setIsImporting(true);
    try {
      const result = await applyImport(backup, decisions);
      toast({
        title: t("Data imported successfully"),
        description: t(
          "{added} added · {replaced} replaced · {copied} copied · {skipped} skipped",
        )
          .replace("{added}", String(result.added))
          .replace("{replaced}", String(result.replaced))
          .replace("{copied}", String(result.copied))
          .replace("{skipped}", String(result.skipped)),
      });
      setImportOpen(false);
      resetImport();
      await reloadWithLoader("reload-boundary");
    } catch (error) {
      toast({
        title: t("Failed to import data"),
        description: (error as Error).message,
        variant: "destructive",
      });
    } finally {
      setIsImporting(false);
    }
  };

  const conflicts = analysis?.conflicts ?? [];

  /* ── Delete ──────────────────────────────────────────────────────────── */
  const handleDeleteAll = async () => {
    setIsDeleting(true);
    try {
      await deleteAllData();
      setDeleteConfirmOpen(false);
      toast({
        title: t("All data deleted"),
        description: t("Your store data has been deleted permanently"),
      });
      setTimeout(() => void reloadWithLoader("reload-boundary"), 1200);
    } catch (error) {
      toast({
        title: t("Failed to delete data"),
        description: (error as Error).message,
        variant: "destructive",
      });
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDeleteOrganization = async () => {
    setIsDeletingOrganization(true);
    try {
      await deleteOrganizationAndData();
      setDeleteOrganizationConfirmOpen(false);
      toast({
        title: t("Organization deleted"),
        description: t(
          "The organization and all associated data have been deleted permanently",
        ),
      });
      setTimeout(() => void reloadWithLoader("reload-boundary"), 1200);
    } catch (error) {
      toast({
        title: t("Failed to delete organization"),
        description: (error as Error).message,
        variant: "destructive",
      });
    } finally {
      setIsDeletingOrganization(false);
    }
  };

  return (
    <>
      {/* Neutral surfaces throughout — the destructive BUTTONS carry the
          danger signal, so the rows themselves need no red tint. */}
      <SettingsSection
        title={t("Data Management")}
        description={t("Backup and restore your store data")}
      >
        <SettingsPanel>
          <SettingsRow
            title={t("Export Data")}
            description={t(
              "Export all store data to a password-protected backup file",
            )}
          >
            <Button
              onClick={() => {
                resetExport();
                setExportOpen(true);
              }}
              disabled={isExporting}
              variant="outline"
              size="settings-inline"
            >
              <SettingsButtonContent
                icon={<Upload className="h-4 w-4" />}
                label={t("Export")}
                showLabelOnMobile
              />
            </Button>
          </SettingsRow>

          <SettingsRow
            title={t("Import Data")}
            description={t(
              "Add data from a backup file — existing records are kept",
            )}
          >
            <Button
              onClick={() => {
                resetImport();
                setImportOpen(true);
              }}
              disabled={isImporting}
              variant="outline"
              size="settings-inline"
            >
              <SettingsButtonContent
                icon={<Download className="h-4 w-4" />}
                label={t("Import")}
                showLabelOnMobile
              />
            </Button>
          </SettingsRow>

          {/* Destructive rows keep their RED title — the surface is neutral,
              the label and the button carry the warning. */}
          <SettingsRow
            title={
              <span className="text-destructive">{t("Delete All Data")}</span>
            }
            description={t("Delete all store data permanently")}
          >
            <Button
              onClick={() => {
                setUnderstoodWarning(false);
                setDeleteConfirmOpen(true);
              }}
              disabled={isDeleting}
              variant="destructive"
              size="settings-inline"
            >
              <SettingsButtonContent
                icon={<Trash2 className="h-4 w-4" />}
                label={t("Delete")}
                showLabelOnMobile
              />
            </Button>
          </SettingsRow>

          <SettingsRow
            title={
              <span className="text-destructive">
                {t("Delete Organization")}
              </span>
            }
            description={t(
              "Delete this organization and all associated data permanently",
            )}
          >
            <Button
              onClick={() => {
                setUnderstoodOrganizationWarning(false);
                setDeleteOrganizationConfirmOpen(true);
              }}
              disabled={isDeletingOrganization}
              variant="destructive"
              size="settings-inline"
              aria-label={t("Delete Organization")}
              title={t("Delete Organization")}
            >
              {/* Bare verb like the row above — the row title says what is
                  being deleted; aria-label keeps the full phrase. */}
              <SettingsButtonContent
                icon={<Trash2 className="h-4 w-4" />}
                label={t("Delete")}
                showLabelOnMobile
              />
            </Button>
          </SettingsRow>
        </SettingsPanel>
      </SettingsSection>

      {/* ── Export password dialog ──────────────────────────────────────── */}
      <Dialog
        open={exportOpen}
        onOpenChange={(open) => {
          if (!isExporting) setExportOpen(open);
        }}
      >
        <FormDialogShell
          contentClassName="max-w-md"
          title={t("Export Data")}
          description={t(
            "Set a password — the backup file is encrypted and can only be imported with it.",
          )}
          scrollBody={false}
        >
          <div className="space-y-3">
            <Field>
              <FieldLabel htmlFor="export-password">{t("Password")}</FieldLabel>
              <Input
                id="export-password"
                type="password"
                autoComplete="new-password"
                value={exportPassword}
                onChange={(e) => setExportPassword(e.target.value)}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="export-confirm">
                {t("Confirm password")}
              </FieldLabel>
              <Input
                id="export-confirm"
                type="password"
                autoComplete="new-password"
                value={exportConfirm}
                onChange={(e) => setExportConfirm(e.target.value)}
              />
            </Field>
          </div>
          <FormDialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isExporting}
              onClick={() => setExportOpen(false)}
            >
              <X className="h-4 w-4" />
              {t("Cancel")}
            </Button>
            <Button type="button" disabled={isExporting} onClick={handleExport}>
              {isExporting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Upload className="mr-2 h-4 w-4" />
              )}
              {t("Download backup")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>

      {/* ── Import dialog (pick → review/resolve → apply) ────────────────── */}
      <Dialog
        open={importOpen}
        onOpenChange={(open) => {
          if (!isAnalyzing && !isImporting) {
            setImportOpen(open);
            if (!open) resetImport();
          }
        }}
      >
        <FormDialogShell
          contentClassName={analysis ? "max-w-2xl" : "max-w-md"}
          title={t("Import Data")}
          description={
            analysis
              ? t("Review what will be imported")
              : t(
                  "Select an encrypted backup file (.lmkorvin) and its password",
                )
          }
        >
          {!analysis ? (
            <>
              <div className="space-y-3">
                <EmptyState
                  className={cn(
                    "cursor-pointer border-muted-foreground/30 bg-transparent transition-colors hover:border-muted-foreground/50",
                    importFile && "border-primary/50",
                  )}
                  icon={<Upload className="h-7 w-7 text-muted-foreground" />}
                  title={
                    importFile ? importFile.name : t("Click to choose a file")
                  }
                  description={t("Select backup file")}
                  onClick={() => fileInputRef.current?.click()}
                />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".lmkorvin,application/octet-stream"
                  className="hidden"
                  onChange={(e) => setImportFile(e.target.files?.[0] ?? null)}
                />
                <Field>
                  <FieldLabel htmlFor="import-password">
                    {t("Password")}
                  </FieldLabel>
                  <Input
                    id="import-password"
                    type="password"
                    autoComplete="off"
                    value={importPassword}
                    onChange={(e) => setImportPassword(e.target.value)}
                  />
                </Field>
              </div>
              <FormDialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isAnalyzing}
                  onClick={() => setImportOpen(false)}
                >
                  <X className="h-4 w-4" />
                  {t("Cancel")}
                </Button>
                <Button
                  type="button"
                  disabled={isAnalyzing || !importFile || !importPassword}
                  onClick={handleAnalyze}
                >
                  {isAnalyzing ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Check className="mr-2 h-4 w-4" />
                  )}
                  {t("Continue")}
                </Button>
              </FormDialogFooter>
            </>
          ) : (
            <>
              <div className="space-y-4">
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-lg border border-border bg-card p-2">
                    <p className="text-lg font-semibold">{analysis.adds}</p>
                    <p className="text-xs text-muted-foreground">{t("New")}</p>
                  </div>
                  <div className="rounded-lg border border-border bg-card p-2">
                    <p className="text-lg font-semibold">
                      {analysis.identical}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t("Already present")}
                    </p>
                  </div>
                  <div className="rounded-lg border border-border bg-card p-2">
                    <p className="text-lg font-semibold">{conflicts.length}</p>
                    <p className="text-xs text-muted-foreground">
                      {t("Conflicts")}
                    </p>
                  </div>
                </div>

                {conflicts.length > 0 ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-medium">
                        {t("Resolve conflicts")}
                      </p>
                      <div className="flex items-center gap-2 text-xs">
                        <span className="text-muted-foreground">
                          {t("Set all:")}
                        </span>
                        <button
                          type="button"
                          className="text-primary hover:underline"
                          onClick={() => setAllDecisions("existing")}
                        >
                          {t("Keep existing")}
                        </button>
                        <button
                          type="button"
                          className="text-primary hover:underline"
                          onClick={() => setAllDecisions("imported")}
                        >
                          {t("Use imported")}
                        </button>
                        <button
                          type="button"
                          className="text-primary hover:underline"
                          onClick={() => setAllDecisions("both")}
                        >
                          {t("Keep both")}
                        </button>
                      </div>
                    </div>
                    <div className="korvin-scrollbar-hidden max-h-[44vh] space-y-2 overflow-y-auto">
                      {conflicts.map((c) => (
                        <ConflictRow
                          key={`${c.table}:${c.publicId}`}
                          conflict={c}
                          value={decisions[c.table]?.[c.publicId] ?? "existing"}
                          onChange={(v) => setDecision(c.table, c.publicId, v)}
                        />
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">
                    {t("No conflicts — everything can be imported safely.")}
                  </p>
                )}
              </div>

              <FormDialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isImporting}
                  onClick={() => {
                    setAnalysis(null);
                    setBackup(null);
                  }}
                >
                  <ArrowLeft className="mr-2 h-4 w-4" />
                  {t("Back")}
                </Button>
                <Button
                  type="button"
                  disabled={isImporting}
                  onClick={handleApplyImport}
                >
                  {isImporting ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="mr-2 h-4 w-4" />
                  )}
                  {t("Import")}
                </Button>
              </FormDialogFooter>
            </>
          )}
        </FormDialogShell>
      </Dialog>

      {/* ── Delete All confirmation ─────────────────────────────────────── */}
      <Dialog
        open={deleteConfirmOpen}
        onOpenChange={(open) => {
          if (!isDeleting) setDeleteConfirmOpen(open);
        }}
      >
        <FormDialogShell
          contentClassName="max-w-2xl"
          title={t("Confirm Delete All Data")}
          description={t(
            "This permanently deletes ALL of this organization's data — customers, products & services, inventory, sales, invoices, vehicles, appointments, and everything else. Your organization settings are kept.",
          )}
          scrollBody={false}
        >
          <div className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3">
            <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-destructive" />
            <div className="flex-1 space-y-3">
              <p className="text-sm font-medium text-destructive">
                {t("This action is not reversible without a backup")}
              </p>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="understand-warning"
                  className="h-5 w-5 border-destructive/70 data-[state=checked]:border-destructive data-[state=checked]:bg-destructive"
                  checked={understoodWarning}
                  onCheckedChange={(c) => setUnderstoodWarning(c as boolean)}
                />
                <label
                  htmlFor="understand-warning"
                  className="cursor-pointer text-sm"
                >
                  {t(
                    "I understand this action is permanent and cannot be undone without a backup",
                  )}
                </label>
              </div>
            </div>
          </div>
          <FormDialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isDeleting}
              onClick={() => setDeleteConfirmOpen(false)}
            >
              <X className="h-4 w-4" />
              {t("Cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={isDeleting || !understoodWarning}
              onClick={handleDeleteAll}
            >
              {isDeleting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-2 h-4 w-4" />
              )}
              {t("Delete")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>

      {/* ── Delete Organization confirmation ────────────────────────────── */}
      <Dialog
        open={deleteOrganizationConfirmOpen}
        onOpenChange={(open) => {
          if (!isDeletingOrganization) setDeleteOrganizationConfirmOpen(open);
        }}
      >
        <FormDialogShell
          contentClassName="max-w-2xl"
          title={t("Confirm Delete Organization")}
          description={t(
            "This will permanently delete the organization, its members, invitations, and all associated business data",
          )}
          scrollBody={false}
        >
          <div className="flex items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/10 p-3">
            <AlertCircle className="mt-0.5 h-5 w-5 flex-shrink-0 text-destructive" />
            <div className="flex-1 space-y-3">
              <p className="text-sm font-medium text-destructive">
                {t("This action is not reversible without a backup")}
              </p>
              <div className="flex items-center gap-2">
                <Checkbox
                  id="understand-org-warning"
                  className="h-5 w-5 border-destructive/70 data-[state=checked]:border-destructive data-[state=checked]:bg-destructive"
                  checked={understoodOrganizationWarning}
                  onCheckedChange={(c) =>
                    setUnderstoodOrganizationWarning(c as boolean)
                  }
                />
                <label
                  htmlFor="understand-org-warning"
                  className="cursor-pointer text-sm"
                >
                  {t(
                    "I understand this action is permanent and cannot be undone without a backup",
                  )}
                </label>
              </div>
            </div>
          </div>
          <FormDialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isDeletingOrganization}
              onClick={() => setDeleteOrganizationConfirmOpen(false)}
            >
              <X className="h-4 w-4" />
              {t("Cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={
                isDeletingOrganization || !understoodOrganizationWarning
              }
              onClick={handleDeleteOrganization}
            >
              {isDeletingOrganization ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Trash2 className="mr-2 h-4 w-4" />
              )}
              {t("Delete Organization")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>
    </>
  );
};

export default DataManagement;
