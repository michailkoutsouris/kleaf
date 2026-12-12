import * as React from "react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import type { DialogSize } from "@/components/ui/dialog";
import { ConfirmationShell, FormDialogFooter } from "@/components/ui/form-dialog-shell";
import { XIcon } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";

interface ConfirmDialogProps {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  size?: DialogSize;
  /** The hold button's words ("Hold to delete"); it is pressed and held for HOLD_TIME. */
  confirmLabel: string;
  confirmIcon: ReactNode;
  /** A removing action: the button is red. */
  destructive?: boolean;
  /** Left out when the action cannot run (the record is still referenced): only Cancel shows. */
  onConfirm?: () => void;
  /** The hold button shows but cannot be pressed yet (a box to tick first). */
  confirmDisabled?: boolean;
  loading?: boolean;
  loadingLabel?: string;
  /** Cancel is off while the action runs; a dialog still checking something first can keep it on. */
  cancelDisabled?: boolean;
  cancelLabel?: string;
  cancelIcon?: ReactNode;
  /** The Cancel button's own action, when it is not just closing (reload the current values). */
  onCancel?: () => void;
}

/**
 * The one confirmation: a FormDialogShell in confirmation mode with Cancel and
 * a hold-to-confirm button, which takes focus as it opens so a keyboard user
 * can hold Enter or Space. A stray click outside never confirms or closes it.
 */
export function ConfirmDialog({
  open,
  onClose,
  title,
  description,
  children,
  size = "lg",
  confirmLabel,
  confirmIcon,
  destructive = false,
  onConfirm,
  confirmDisabled = false,
  loading = false,
  loadingLabel,
  cancelDisabled = loading,
  cancelLabel = t("Cancel"),
  cancelIcon = <XIcon />,
  onCancel,
}: ConfirmDialogProps) {
  const confirm = React.useRef<HTMLButtonElement>(null);
  return (
    <ConfirmationShell
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      size={size}
      initialFocus={onConfirm ? confirm : undefined}
    >
      {children}
      <FormDialogFooter>
        <Button type="button" variant="outline" onClick={onCancel ?? onClose} disabled={cancelDisabled}>
          {cancelIcon}
          {cancelLabel}
        </Button>
        {onConfirm ? (
          <Button
            ref={confirm}
            type="button"
            variant={destructive ? "destructive" : "default"}
            holdToConfirm
            holdLabel={confirmLabel}
            loading={loading}
            loadingLabel={loadingLabel}
            onClick={onConfirm}
            disabled={confirmDisabled}
          >
            {confirmIcon}
          </Button>
        ) : null}
      </FormDialogFooter>
    </ConfirmationShell>
  );
}
