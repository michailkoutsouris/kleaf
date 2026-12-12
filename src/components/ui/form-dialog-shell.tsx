import * as React from "react";
import type { HTMLAttributes, ReactNode } from "react";

import {
  DIALOG_SIZES,
  DIALOG_SURFACE,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogDismissButton,
  DialogHeader,
  DialogScrollBody,
  DialogTitle,
  useFrozenWhileClosing,
  type DialogSize,
} from "@/components/ui/dialog";
import { DialogPaneContext, useDialogPane } from "@/components/ui/dialog-keys";
import { DialogSidecarHost, SidecarLayoutReset, useInSidecarLayout, type SidecarAction } from "@/components/ui/dialog-sidecar";
import { Button, type ButtonProps } from "@/components/ui/button";
import { FieldRegistryContext, type FieldRegistry } from "@/components/ui/field";
import { FloppyDiskIcon, PlusIcon, XIcon } from "@/components/ui/phosphor-icons";
import { Separator } from "@/components/ui/separator";
import { noteDiscreetModeBlocked } from "@/lib/discreet-mode";
import { useDiscreet } from "@/lib/formats";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const ConfirmationDialogContext = React.createContext(false);
/** The dialog's onClose, for its footer's Cancel/Close button. */
const DialogCloseContext = React.createContext<(() => void) | null>(null);

interface FormDialogShellProps {
  open: boolean;
  /** Runs for every way out: Escape, the corner X, an outside click when allowed, discreet mode. */
  onClose: () => void;
  /** Set while a sub-view is open (an editor inside a list dialog): Escape and the X step back
   *  to the main view instead of closing, so the work in it is not lost. Discreet mode still closes. */
  onBack?: () => void;
  title?: ReactNode;
  description?: ReactNode;
  children: ReactNode;
  size?: DialogSize;
  headerClassName?: string;
  bodyClassName?: string;
  scrollBody?: boolean;
  /** Allow closing by clicking outside. Add/edit forms keep this false so a
   *  stray click never loses a half-filled form. */
  allowDismiss?: boolean;
  /** Shows prices, amounts, a price field or a document: discreet mode keeps it closed and says why. */
  showsMoney?: boolean;
  /** Quick-add buttons beside the dialog; each opens a related dialog beside it. */
  quickAdd?: SidecarAction[];
  /** The form's fields (useFieldRegistry), for focusing the first refused one. */
  fields?: FieldRegistry;
}

/** What only ConfirmDialog sets: a form dialog is never a confirmation. */
interface ShellProps extends FormDialogShellProps {
  /** A confirmation: no corner X, a firmer landing, an alertdialog role, wrapping actions. */
  confirmation?: boolean;
  /** What takes focus as the dialog opens, instead of its first field (the hold button). */
  initialFocus?: React.RefObject<HTMLElement>;
}

/**
 * Discreet mode (docs/discreet-mode.md): a dialog that declares `showsMoney`
 * is never drawn while the mode is on. As it opens, or as the mode turns on
 * under it, it closes and the notice says how to turn the mode off.
 */
const useDiscreetClose = (open: boolean, showsMoney: boolean, onClose: () => void): boolean => {
  const sealed = useDiscreet() && showsMoney;
  const close = React.useRef(onClose);
  close.current = onClose;
  React.useEffect(() => {
    if (!sealed || !open) return;
    noteDiscreetModeBlocked();
    close.current();
  }, [sealed, open]);
  return sealed;
};

/**
 * The one form dialog: it owns open/close (the corner X, Escape and an allowed
 * outside click all run `onClose`), a size from the scale, the header, the
 * scrolling body, Enter for its footer's submit button, discreet mode, and the
 * quick-add sidecar. The content root is a plain element, never a `<form>`: a
 * Radix Select inside a form mirrors itself into a hidden native select that a
 * form reset empties. Enter submits through the keyboard engine instead.
 */
const Shell = (props: ShellProps) => {
  const {
    open,
    onClose,
    onBack,
    title,
    description,
    children,
    size = "lg",
    headerClassName,
    bodyClassName,
    scrollBody = true,
    allowDismiss = false,
    confirmation = false,
    showsMoney = false,
    quickAdd,
    fields,
    initialFocus,
  } = props;
  const sidecar = useInSidecarLayout();
  const dismiss = onBack ?? onClose;
  // The pane as state: a standalone dialog's node arrives a render late (it is in a portal).
  const [content, setContent] = React.useState<HTMLDivElement | null>(null);
  const sealed = useDiscreetClose(open, showsMoney, onClose);
  const pane = useDialogPane(sidecar ? content : null, Boolean(sidecar?.active));

  // A pane takes focus when it becomes the front one after a swap (the related
  // pane opening, or closing back to the host): the swap unmounts what had it.
  const front = sidecar?.front ?? false;
  const wasFront = React.useRef<boolean | null>(null);
  React.useEffect(() => {
    if (!sidecar || !content) return;
    const before = wasFront.current;
    wasFront.current = front;
    if (front && (before === false || (before === null && sidecar.secondary)) && !content.contains(document.activeElement)) {
      content.focus({ preventScroll: true });
    }
  }, [sidecar, content, front]);

  const inner = useFrozenWhileClosing(
    <ConfirmationDialogContext.Provider value={confirmation}>
      <DialogCloseContext.Provider value={onClose}>
        <FieldRegistryContext.Provider value={fields ?? null}>
          {title ? (
            <>
              <DialogHeader className={headerClassName}>
                <DialogTitle>{title}</DialogTitle>
                {description ? <DialogDescription>{description}</DialogDescription> : null}
              </DialogHeader>
              <Separator className="flex-shrink-0" />
            </>
          ) : null}
          {scrollBody ? (
            <DialogScrollBody className={cn("flex min-h-0 flex-1 flex-col", bodyClassName)}>
              {children}
            </DialogScrollBody>
          ) : (
            <div className={cn("flex flex-col", bodyClassName)}>{children}</div>
          )}
        </FieldRegistryContext.Provider>
      </DialogCloseContext.Provider>
    </ConfirmationDialogContext.Provider>,
  );

  if (sealed) return null;

  if (sidecar) {
    // A pane inside the sidecar: the same card as a standalone dialog, capped to
    // the viewport with its own inner scroll (the `-3rem` is the host overlay's
    // padding, which gives the shadow room). It keeps its size beside a second
    // pane; the host overlay scrolls sideways when the two don't fit.
    return (
      <div
        ref={setContent}
        // Focusable (not tabbable), so it can take focus after a pane swap.
        tabIndex={-1}
        className={cn(
          "kleaf-scrollbar-hidden relative flex flex-col gap-4 overflow-hidden overscroll-contain w-[calc(100vw-2rem)] max-h-[calc(100dvh_-_3rem_-_var(--sidecar-strip-h,0px))]",
          DIALOG_SURFACE,
          DIALOG_SIZES[size],
        )}
      >
        <DialogPaneContext.Provider value={pane}>
          <SidecarLayoutReset>{inner}</SidecarLayoutReset>
        </DialogPaneContext.Provider>
        {!confirmation ? <DialogDismissButton onClick={dismiss} /> : null}
      </div>
    );
  }

  if (quickAdd?.length) {
    return (
      <DialogSidecarHost open={open} onClose={dismiss} actions={quickAdd}>
        <Shell {...props} quickAdd={undefined} />
      </DialogSidecarHost>
    );
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) dismiss(); }}>
      <DialogContent
        ref={setContent}
        size={size}
        dismissible={!confirmation}
        allowDismiss={allowDismiss}
        firm={confirmation}
        onOpenAutoFocus={(event) => {
          const target = initialFocus?.current;
          if (target && !(target as HTMLButtonElement).disabled) {
            event.preventDefault();
            target.focus();
          }
        }}
        {...(confirmation ? { role: "alertdialog" } : {})}
        // A title-only dialog is described by nothing, said so to Radix rather than with filler text.
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn("flex flex-col max-h-[90vh]", scrollBody ? "overflow-hidden" : "overflow-y-auto")}
      >
        {inner}
      </DialogContent>
    </Dialog>
  );
};

type FooterChild = React.ReactElement<{
  type?: string;
  holdToConfirm?: boolean;
  ref?: React.Ref<HTMLButtonElement>;
}>;

interface FormDialogFooterProps extends HTMLAttributes<HTMLDivElement> {
  /** The removing or stepping-back action at the leading edge (Delete, Back), before the dismiss button. */
  leading?: ReactNode;
  /** The dismiss button, first in the row: "Cancel" on a form, "Close" where there is nothing to save. */
  cancel?: "Cancel" | "Close";
  /** What the dismiss button runs: the dialog's onClose unless the footer belongs to a sub-view. */
  onCancel?: () => void;
  /** A save is running: the dismiss button waits for it. */
  busy?: boolean;
}

/**
 * The dialog's actions: a removing one (Delete) in `leading`, then the dismiss
 * button (`cancel`), the primary one last. The button with `type="submit"` is
 * the one Enter presses; a hold-to-confirm button owns its own Enter. A
 * sibling after the body content, sticky over a hairline so a long form's
 * actions stay in reach while it scrolls.
 */
const FormDialogFooter = ({ className, children, leading, cancel, onCancel, busy, ...props }: FormDialogFooterProps) => {
  const confirmation = React.useContext(ConfirmationDialogContext);
  const close = React.useContext(DialogCloseContext);
  const pane = React.useContext(DialogPaneContext);
  const setSubmit = pane?.setSubmit;
  React.useEffect(() => () => setSubmit?.(null), [setSubmit]);
  return (
    <div
      data-dialog-footer=""
      className={cn(
        "sticky bottom-0 z-30 mt-6 flex w-full flex-shrink-0 justify-end gap-2 border-t border-border bg-card pb-px pt-4 [&>*]:w-auto",
        confirmation ? "flex-wrap" : "flex-row [&>*]:min-w-[6.5rem]",
        className,
      )}
      {...props}
    >
      {leading}
      {cancel ? (
        <Button type="button" variant="outline" onClick={onCancel ?? close ?? undefined} disabled={busy}>
          <XIcon />
          {cancel === "Close" ? t("Close") : t("Cancel")}
        </Button>
      ) : null}
      {React.Children.map(children, (child) => {
        if (!React.isValidElement(child)) return child;
        const button = child as FooterChild;
        if (child.type !== SaveButton && (button.props.type !== "submit" || button.props.holdToConfirm)) return child;
        return React.cloneElement(button, { ref: setSubmit });
      })}
    </div>
  );
};

/**
 * THE save of a form dialog, last in its FormDialogFooter, and the button
 * Enter presses. A new record's save shows a plus, a saved one's a floppy
 * disk; the label stays the dialog's own ("Add Customer", "Update Bill").
 */
const SaveButton = React.forwardRef<HTMLButtonElement, Omit<ButtonProps, "type"> & { isNew?: boolean }>(
  ({ isNew = false, children, ...props }, ref) => (
    <Button ref={ref} type="submit" {...props}>
      {isNew ? <PlusIcon /> : <FloppyDiskIcon />}
      {children}
    </Button>
  ),
);
SaveButton.displayName = "SaveButton";

const FormDialogShell = (props: FormDialogShellProps) => <Shell {...props} />;

/** ConfirmDialog's base (ui/confirm-dialog.tsx); everything else uses ConfirmDialog. */
const ConfirmationShell = (props: Omit<ShellProps, "confirmation">) => <Shell {...props} confirmation />;

export { ConfirmationShell, FormDialogShell, FormDialogFooter, SaveButton };
