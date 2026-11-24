import { useState, useCallback, useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  SettingsEmptyState,
  SettingsSection,
} from "@/components/ui/settings-panel";
import { Dialog } from "@/components/ui/dialog";
import DeleteConfirmDialog from "@/components/DeleteConfirmDialog";
import {
  SettingsButtonContent,
  SETTINGS_MOBILE_ICON_BUTTON_CLASS,
} from "@/components/settings/SettingsButtonContent";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import {
  Fingerprint,
  Plus,
  Trash2,
  Pencil,
  Loader2,
  X,
  Save,
} from "@/components/ui/phosphor-icons";
import { authClient, useSession } from "@/lib/auth-client";

interface PasskeyRecord {
  id: string;
  name?: string;
  credentialID: string;
  deviceType: string;
  backedUp: boolean;
  createdAt: Date | string;
  transports?: string;
}

const PasskeySettingsCard = () => {
  const { data: session, isPending: sessionPending } = useSession();
  const { toast } = useToast();

  // List passkeys state
  const [passkeys, setPasskeys] = useState<PasskeyRecord[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [listLoaded, setListLoaded] = useState(false);

  // Add passkey state
  const [addLoading, setAddLoading] = useState(false);
  const [showAddDialog, setShowAddDialog] = useState(false);
  const [newPasskeyName, setNewPasskeyName] = useState("");

  // Rename passkey state
  const [showRenameDialog, setShowRenameDialog] = useState(false);
  const [renameId, setRenameId] = useState("");
  const [renameName, setRenameName] = useState("");
  const [renameLoading, setRenameLoading] = useState(false);

  // Delete passkey state
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const [deleteId, setDeleteId] = useState("");
  const [deleteName, setDeleteName] = useState("");
  const [deleteLoading, setDeleteLoading] = useState(false);

  const fetchPasskeys = useCallback(async () => {
    setListLoading(true);
    try {
      const res = await fetch("/api/auth/passkey/list-user-passkeys", {
        credentials: "include",
      });
      if (!res.ok) throw new Error("Failed to fetch passkeys");
      const data = await res.json();
      setPasskeys(data || []);
      setListLoaded(true);
    } catch (err) {
      console.error("Error fetching passkeys:", err);
      toast({
        title: t("Couldn't load data"),
        description: t("Failed to load passkeys"),
        variant: "destructive",
      });
    } finally {
      setListLoading(false);
    }
  }, [toast]);

  // Fetch passkeys on first render when session is available
  useEffect(() => {
    if (session && !listLoaded && !listLoading) {
      fetchPasskeys();
    }
  }, [session, listLoaded, listLoading, fetchPasskeys]);

  const handleAddPasskey = useCallback(async () => {
    setAddLoading(true);
    try {
      const result = await authClient.passkey.addPasskey({
        name: newPasskeyName || undefined,
      });

      if (result?.error) {
        // User cancellation
        if (
          result.error.message?.includes("cancelled") ||
          result.error.message?.includes("canceled") ||
          result.error.message?.includes("aborted")
        ) {
          return;
        }
        throw new Error(result.error.message || "Failed to add passkey");
      }

      toast({
        title: t("Passkey added"),
        description: t("Passkey registered successfully"),
      });

      setShowAddDialog(false);
      setNewPasskeyName("");
      await fetchPasskeys();
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to add passkey";
      // Ignore user-cancelled prompts
      if (
        message.includes("cancelled") ||
        message.includes("canceled") ||
        message.includes("aborted") ||
        message.includes("NotAllowedError")
      ) {
        return;
      }
      toast({
        title: t("Couldn't save changes"),
        description: t(message) || t("Failed to add passkey"),
        variant: "destructive",
      });
    } finally {
      setAddLoading(false);
    }
  }, [newPasskeyName, fetchPasskeys, toast]);

  const handleRenamePasskey = useCallback(async () => {
    if (!renameName.trim()) {
      toast({
        title: t("Couldn't save changes"),
        description: t("Name is required"),
        variant: "destructive",
      });
      return;
    }

    setRenameLoading(true);
    try {
      const res = await fetch("/api/auth/passkey/update-passkey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id: renameId, name: renameName.trim() }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.message || t("Failed to rename passkey"));
      }

      toast({
        title: t("Passkey renamed"),
        description: t("Passkey renamed"),
      });

      setShowRenameDialog(false);
      setRenameId("");
      setRenameName("");
      await fetchPasskeys();
    } catch (err) {
      toast({
        title: t("Couldn't save changes"),
        description:
          (err instanceof Error && err.message) ||
          t("Failed to rename passkey"),
        variant: "destructive",
      });
    } finally {
      setRenameLoading(false);
    }
  }, [renameId, renameName, fetchPasskeys, toast]);

  const handleDeletePasskey = useCallback(async () => {
    setDeleteLoading(true);
    try {
      const res = await fetch("/api/auth/passkey/delete-passkey", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ id: deleteId }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data?.message || t("Failed to delete passkey"));
      }

      toast({
        title: t("Passkey removed"),
        description: t("Passkey deleted"),
      });

      setShowDeleteDialog(false);
      setDeleteId("");
      setDeleteName("");
      await fetchPasskeys();
    } catch (err) {
      toast({
        title: t("Couldn't delete"),
        description:
          (err instanceof Error && err.message) ||
          t("Failed to delete passkey"),
        variant: "destructive",
      });
    } finally {
      setDeleteLoading(false);
    }
  }, [deleteId, fetchPasskeys, toast]);

  const formatDate = (date: Date | string) => {
    const d = typeof date === "string" ? new Date(date) : date;
    return d.toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  };

  if (sessionPending) {
    return (
      <SettingsSection title={t("Passkeys")} description={t("Loading...")} />
    );
  }

  return (
    <>
      <SettingsSection
        title={t("Passkeys")}
        description={t("Sign in securely with biometrics or security keys")}
        actions={
          <Button
            size="settings-action"
            className={SETTINGS_MOBILE_ICON_BUTTON_CLASS}
            onClick={() => {
              setNewPasskeyName("");
              setShowAddDialog(true);
            }}
            aria-label={t("Add Passkey")}
            title={t("Add Passkey")}
          >
            <SettingsButtonContent
              icon={<Plus className="h-4 w-4" />}
              label={t("Add Passkey")}
            />
          </Button>
        }
      >
        <div className="space-y-4">
          {listLoading && !listLoaded ? (
            <div className="flex items-center justify-center py-8 text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              {t("Loading passkeys...")}
            </div>
          ) : passkeys.length === 0 ? (
            <SettingsEmptyState icon={Fingerprint}>
              {t(
                "No passkeys registered. Add a passkey to enable passwordless sign-in with your fingerprint, face, or security key.",
              )}
            </SettingsEmptyState>
          ) : (
            <div className="space-y-2">
              {passkeys.map((pk) => (
                <div
                  key={pk.id}
                  className="flex items-center gap-3 rounded-lg border p-3"
                >
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg border bg-background">
                    <Fingerprint className="h-5 w-5 text-muted-foreground" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium truncate">
                      {pk.name || t("Unnamed passkey")}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {t("Added")} {formatDate(pk.createdAt)}
                      {pk.backedUp && ` - ${t("Synced")}`}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8"
                      onClick={() => {
                        setRenameId(pk.id);
                        setRenameName(pk.name || "");
                        setShowRenameDialog(true);
                      }}
                      aria-label={t("Rename")}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-8 w-8 text-destructive hover:text-destructive"
                      onClick={() => {
                        setDeleteId(pk.id);
                        setDeleteName(pk.name || t("Unnamed passkey"));
                        setShowDeleteDialog(true);
                      }}
                      aria-label={t("Delete")}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </SettingsSection>

      {/* Add Passkey Dialog */}
      <Dialog open={showAddDialog} onOpenChange={setShowAddDialog}>
        <FormDialogShell
          contentClassName="max-w-lg"
          title={t("Add Passkey")}
          description={t(
            "Register a new passkey using your device's biometrics or a security key.",
          )}
        >
          <div className="space-y-4">
            <Field>
              <FieldLabel htmlFor="passkey-name">
                {t("Passkey Name (optional)")}
              </FieldLabel>
              <Input
                id="passkey-name"
                type="text"
                value={newPasskeyName}
                onChange={(e) => setNewPasskeyName(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && handleAddPasskey()}
                placeholder={t("e.g. MacBook Touch ID, YubiKey")}
                disabled={addLoading}
              />
            </Field>
          </div>
          <FormDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowAddDialog(false)}
              disabled={addLoading}
            >
              <X className="h-4 w-4" />
              {t("Cancel")}
            </Button>
            <Button
              type="button"
              onClick={handleAddPasskey}
              disabled={addLoading}
            >
              {addLoading ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  {t("Registering...")}
                </>
              ) : (
                <>
                  <Fingerprint className="mr-2 h-4 w-4" />
                  {t("Register Passkey")}
                </>
              )}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>

      {/* Rename Passkey Dialog */}
      <Dialog
        open={showRenameDialog}
        onOpenChange={(open) => {
          setShowRenameDialog(open);
          if (!open) {
            setRenameId("");
            setRenameName("");
          }
        }}
      >
        <FormDialogShell
          contentClassName="max-w-md"
          title={t("Rename Passkey")}
          description={t("Choose a new name for this passkey.")}
        >
          <Field>
            <FieldLabel htmlFor="rename-passkey">
              {t("Name")}
            </FieldLabel>
            <Input
              id="rename-passkey"
              type="text"
              value={renameName}
              onChange={(e) => setRenameName(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleRenamePasskey()}
              placeholder={t("Enter passkey name")}
              disabled={renameLoading}
              autoFocus
            />
          </Field>
          <FormDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowRenameDialog(false)}
              disabled={renameLoading}
            >
              <X className="h-4 w-4" />
              {t("Cancel")}
            </Button>
            <Button
              type="button"
              onClick={handleRenamePasskey}
              disabled={renameLoading || !renameName.trim()}
            >
              {renameLoading ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Save className="h-4 w-4" />
              )}
              {renameLoading ? t("Saving...") : t("Save")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>

      {/* Delete Passkey Dialog */}
      <DeleteConfirmDialog
        open={showDeleteDialog}
        title={t("Delete Passkey")}
        description={t(
          "This passkey will be permanently removed. You won't be able to use it to sign in.",
        )}
        itemName={deleteName}
        onConfirm={handleDeletePasskey}
        onCancel={() => {
          setShowDeleteDialog(false);
          setDeleteId("");
          setDeleteName("");
        }}
        isLoading={deleteLoading}
        confirmButtonText={t("Delete")}
        loadingButtonText={t("Deleting")}
      />
    </>
  );
};

export default PasskeySettingsCard;
