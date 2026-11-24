import { useState, useEffect } from "react";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  FormDialogFooter,
  FormDialogShell,
} from "@/components/ui/form-dialog-shell";
import { Input } from "@/components/ui/input";
import {
  SettingsPanel,
  SettingsRow,
  SettingsSection,
} from "@/components/ui/settings-panel";
import {
  AlertCircle,
  Loader2,
  Lock,
  Pencil,
  Save,
  X,
} from "@/components/ui/phosphor-icons";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  getPasswordRequirements,
  allPasswordRequirementsMet,
  getPasswordsMatchRequirement,
  PasswordStrengthChecklist,
} from "@/components/PasswordStrengthChecklist";
import { ProfileAvatarButton } from "@/components/profile-avatar/ProfileAvatarButton";
import { ProfileAvatarEditorDialog } from "@/components/profile-avatar/ProfileAvatarEditorDialog";
import {
  userPasswordChangeSchema,
  userProfileSchema,
  validateInput,
} from "@/lib/validation";
import {
  SettingsButtonContent,
} from "@/components/settings/SettingsButtonContent";

const UserSettingsCard = () => {
  const { user, updateProfile, updateAvatar, changePassword } = useAuth();
  const { toast } = useToast();
  const [isEditing, setIsEditing] = useState(false);
  const [avatarDialogOpen, setAvatarDialogOpen] = useState(false);
  const [passwordDialogOpen, setPasswordDialogOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  const [formData, setFormData] = useState({
    firstName: "",
    lastName: "",
  });

  const [passwordData, setPasswordData] = useState({
    currentPassword: "",
    newPassword: "",
    newPasswordConfirm: "",
  });

  // Password requirement checklist (shared helper)
  const passwordRequirements = getPasswordRequirements(passwordData.newPassword);
  const allRequirementsMet = allPasswordRequirementsMet(passwordRequirements);

  useEffect(() => {
    if (user) {
      setFormData({
        firstName: user.firstName || "",
        lastName: user.lastName || "",
      });
    }
  }, [user]);

  const handleSaveProfile = async () => {
    const validation = validateInput(userProfileSchema, formData);
    if (!validation.success) {
      toast({
        title: t("Couldn't save changes"),
        description: validation.error,
        variant: "destructive",
      });
      return;
    }

    setIsSaving(true);
    try {
      const result = await updateProfile({
        firstName: validation.data.firstName,
        lastName: validation.data.lastName,
      });

      if (result.success) {
        toast({
          title: t("Profile updated"),
          description: t("Your profile has been updated successfully."),
        });
        setIsEditing(false);
      } else {
        toast({
          title: t("Couldn't save changes"),
          description: result.error || t("Failed to update profile."),
          variant: "destructive",
        });
      }
    } catch {
      toast({
        title: t("Couldn't save changes"),
        description: t("Failed to update profile."),
        variant: "destructive",
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleChangePassword = async () => {
    const validation = validateInput(userPasswordChangeSchema, passwordData);
    if (!validation.success) {
      toast({
        title: t("Couldn't save changes"),
        description: validation.error,
        variant: "destructive",
      });
      return;
    }

    setIsChangingPassword(true);
    try {
      const result = await changePassword(
        validation.data.currentPassword,
        validation.data.newPassword,
      );

      if (result.success) {
        toast({
          title: t("Changes saved"),
          description: t(
            "Password changed successfully. Other sessions have been revoked."
          ),
        });
        setPasswordData({
          currentPassword: "",
          newPassword: "",
          newPasswordConfirm: "",
        });
        setPasswordDialogOpen(false);
      } else {
        toast({
          title: t("Couldn't save changes"),
          description: result.error || t("Failed to change password."),
          variant: "destructive",
        });
      }
    } catch {
      toast({
        title: t("Couldn't save changes"),
        description: t("Failed to change password."),
        variant: "destructive",
      });
    } finally {
      setIsChangingPassword(false);
    }
  };

  const handleEdit = () => {
    if (isEditing) {
      handleSaveProfile();
    } else {
      setIsEditing(true);
    }
  };

  const handleCancel = () => {
    setFormData({
      firstName: user?.firstName || "",
      lastName: user?.lastName || "",
    });
    setIsEditing(false);
  };

  const handleRemoveAvatar = async () => {
    const result = await updateAvatar(null);

    if (!result.success) {
      toast({
        title: t("Couldn't save changes"),
        description:
          result.error || t("The profile photo could not be removed."),
        variant: "destructive",
      });
      return;
    }

    toast({
      title: t("Avatar removed"),
      description: t("The profile photo has been removed."),
    });
  };

  const userDisplayName = [user?.firstName, user?.lastName]
    .filter(Boolean)
    .join(" ");
  const userInitials =
    `${user?.firstName?.[0] || ""}${user?.lastName?.[0] || ""}`.toUpperCase();

  const passwordsMismatch =
    passwordData.newPassword !== passwordData.newPasswordConfirm;

  return (
    <>
      <SettingsSection
        title={t("Profile")}
        description={t("Manage your profile information")}
        actions={
          isEditing ? (
            <>
              <Button
                onClick={handleEdit}
                disabled={isSaving}
                size="settings-action"
                aria-label={isSaving ? t("Saving...") : t("Save Changes")}
                title={isSaving ? t("Saving...") : t("Save Changes")}
              >
                <SettingsButtonContent
                  icon={
                    isSaving ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Save className="h-4 w-4" />
                    )
                  }
                  label={isSaving ? t("Saving...") : t("Save Changes")}
                  showLabelOnMobile
                />
              </Button>
              <Button
                variant="outline"
                onClick={handleCancel}
                disabled={isSaving}
                size="settings-action"
                aria-label={t("Cancel")}
                title={t("Cancel")}
              >
                <SettingsButtonContent
                  icon={<X className="h-4 w-4" />}
                  label={t("Cancel")}
                  showLabelOnMobile
                />
              </Button>
            </>
          ) : (
            <Button
              onClick={handleEdit}
              variant="outline"
              size="settings-action"
              aria-label={t("Edit Profile")}
              title={t("Edit Profile")}
            >
              <SettingsButtonContent
                icon={<Pencil className="h-4 w-4" />}
                label={t("Edit Profile")}
                showLabelOnMobile
              />
            </Button>
          )
        }
      >
        <SettingsPanel>
          <SettingsRow
            title={t("Profile photo")}
            description={t("Shown next to your name across the workspace.")}
          >
            <ProfileAvatarButton
              imageUrl={user?.avatarUrl}
              name={userDisplayName || user?.email || t("Profile")}
              fallback={userInitials}
              localImage={
                user?.baUserId
                  ? { kind: "profile", id: user.baUserId }
                  : undefined
              }
              onUpdate={() => setAvatarDialogOpen(true)}
              onRemove={handleRemoveAvatar}
              className="h-12 w-12 text-sm"
              ariaLabel={t("Change profile photo")}
            />
          </SettingsRow>

          <SettingsRow
            wideControl
            title={t("Email")}
            description={t("Used to sign in. It can't be changed here.")}
          >
            <Input
              id="email"
              value={user?.email || ""}
              disabled
              aria-label={t("Email")}
            />
          </SettingsRow>

          <SettingsRow
            wideControl
            title={t("First Name")}
            description={t("Select Edit Profile to change your name.")}
          >
            <Input
              id="firstName"
              type="text"
              placeholder={t("Enter first name")}
              value={formData.firstName}
              onChange={(e) =>
                setFormData({ ...formData, firstName: e.target.value })
              }
              disabled={!isEditing}
              aria-label={t("First Name")}
            />
          </SettingsRow>

          <SettingsRow
            wideControl
            title={t("Last Name")}
            description={t("Shown with your first name on records you create.")}
          >
            <Input
              id="lastName"
              type="text"
              placeholder={t("Enter last name")}
              value={formData.lastName}
              onChange={(e) =>
                setFormData({ ...formData, lastName: e.target.value })
              }
              disabled={!isEditing}
              aria-label={t("Last Name")}
            />
          </SettingsRow>

          <SettingsRow
            title={t("Password")}
            description={t(
              "Change the password used to sign in to this account.",
            )}
          >
            <Button
              variant="outline"
              size="settings-inline"
              onClick={() => setPasswordDialogOpen(true)}
              aria-label={t("Change Password")}
              title={t("Change Password")}
            >
              {/* Visible label is the bare verb, like every other row button
                  (Enable / Disable / Regenerate / Unlink) — the row title
                  already says what is being changed. aria-label keeps the
                  full phrase for screen readers. */}
              <SettingsButtonContent
                icon={<Lock className="h-3.5 w-3.5" />}
                label={t("Change")}
                showLabelOnMobile
              />
            </Button>
          </SettingsRow>
        </SettingsPanel>
      </SettingsSection>

      <Dialog open={passwordDialogOpen} onOpenChange={setPasswordDialogOpen}>
        <FormDialogShell
          contentClassName="max-w-lg"
          title={t("Change Password")}
          description={t(
            "Change the password used to sign in to this account.",
          )}
        >
          <div className="space-y-4">
            <Alert>
              <div className="flex items-center gap-3">
                <AlertCircle className="h-4 w-4 flex-shrink-0" />
                <AlertDescription className="flex-1">
                  {t(
                    "Changing your password will end all active sessions on other devices. You will need to log in again.",
                  )}
                </AlertDescription>
              </div>
            </Alert>

            <Field>
              <FieldLabel htmlFor="currentPassword">
                {t("Current Password")}
              </FieldLabel>
              <Input
                id="currentPassword"
                type="password"
                placeholder={t("Use your current password to confirm")}
                value={passwordData.currentPassword}
                onChange={(e) =>
                  setPasswordData({
                    ...passwordData,
                    currentPassword: e.target.value,
                  })
                }
                disabled={isChangingPassword}
                className="placeholder:text-muted-foreground/55"
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="newPassword">{t("New Password")}</FieldLabel>
              <Input
                id="newPassword"
                type="password"
                placeholder={t("Choose a new strong password")}
                value={passwordData.newPassword}
                onChange={(e) =>
                  setPasswordData({
                    ...passwordData,
                    newPassword: e.target.value,
                  })
                }
                disabled={isChangingPassword}
                className="placeholder:text-muted-foreground/55"
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="newPasswordConfirm">
                {t("Confirm New Password")}
              </FieldLabel>
              <Input
                id="newPasswordConfirm"
                type="password"
                placeholder={t("Repeat the new password")}
                value={passwordData.newPasswordConfirm}
                onChange={(e) =>
                  setPasswordData({
                    ...passwordData,
                    newPasswordConfirm: e.target.value,
                  })
                }
                disabled={isChangingPassword}
                className="placeholder:text-muted-foreground/55"
              />
            </Field>

            <PasswordStrengthChecklist
              requirements={passwordRequirements}
              passwordsMatch={getPasswordsMatchRequirement(
                passwordData.newPassword,
                passwordData.newPasswordConfirm,
              )}
            />
          </div>

          <FormDialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setPasswordDialogOpen(false)}
              disabled={isChangingPassword}
            >
              <X className="h-4 w-4" />
              {t("Cancel")}
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={handleChangePassword}
              disabled={
                isChangingPassword || !allRequirementsMet || passwordsMismatch
              }
            >
              {isChangingPassword ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Lock className="h-4 w-4" />
              )}
              {isChangingPassword ? t("Changing...") : t("Change Password")}
            </Button>
          </FormDialogFooter>
        </FormDialogShell>
      </Dialog>

      {user ? (
        <ProfileAvatarEditorDialog
          open={avatarDialogOpen}
          onOpenChange={setAvatarDialogOpen}
          title={t("Profile photo")}
          localImage={{ kind: "profile", id: user.baUserId }}
          onSave={async (storageId) => {
            const result = await updateAvatar(storageId);
            if (!result.success) {
              throw new Error(result.error || t("Failed to update profile."));
            }
          }}
        />
      ) : null}
    </>
  );
};

export default UserSettingsCard;
