import { useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Loader2, X } from "@/components/ui/phosphor-icons";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { toUserFacingRequestError } from "@/lib/request-timeout";
import { Dialog } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  FormDialogShell,
  FormDialogFooter,
} from "@/components/ui/form-dialog-shell";
import { submitBugReport, submitFeatureRequest } from "@/lib/storage";
import {
  bugReportSchema,
  featureRequestSchema,
  getFirstErrorMessage,
  type BugReportInput,
  type FeatureRequestInput,
} from "@/lib/validation";


// ── Feature Request Dialog ──────────────────────────────────────────

interface FeatureRequestDialogProps {
  open: boolean;
  onClose: () => void;
}

type FeatureRequestFormShape = {
  title: string;
  description: string;
  priority: "low" | "medium" | "high";
};

const emptyFeatureRequest: FeatureRequestFormShape = {
  title: "",
  description: "",
  priority: "medium",
};

export const FeatureRequestDialog = ({
  open,
  onClose,
}: FeatureRequestDialogProps) => {
  const { toast } = useToast();
  const [submitting, setSubmitting] = useState(false);

  const form = useForm<FeatureRequestFormShape, unknown, FeatureRequestInput>({
    resolver: zodResolver(featureRequestSchema),
    defaultValues: emptyFeatureRequest,
    mode: "onSubmit",
  });
  const { watch, setValue, handleSubmit, reset } = form;

  const title = watch("title");
  const description = watch("description");
  const priority = watch("priority");

  useEffect(() => {
    if (open) reset(emptyFeatureRequest);
  }, [open, reset]);

  const handleClose = () => {
    reset(emptyFeatureRequest);
    onClose();
  };

  const onSubmit = async (data: FeatureRequestInput) => {
    setSubmitting(true);
    try {
      await submitFeatureRequest({
        title: data.title,
        description: data.description || undefined,
        priority: data.priority,
      });
      toast({
        title: t("Feature request submitted"),
        description: t("Thanks for sharing your idea."),
      });
      handleClose();
    } catch (error) {
      toast({
        title: t("Couldn't submit request"),
        description: toUserFacingRequestError(
          error,
          t("Failed to submit feature request"),
        ),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const onInvalid = (errors: unknown) => {
    toast({
      title: t("Couldn't submit request"),
      description: getFirstErrorMessage(errors) ?? t("Validation failed"),
      variant: "destructive",
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => !nextOpen && handleClose()}
    >
      <FormDialogShell title={t("Feature Request")}>
        <form
          className="flex h-full flex-col"
          onSubmit={handleSubmit(onSubmit, onInvalid)}
        >
          <div className="space-y-4">
            <Field>
              <FieldLabel
                htmlFor="dashboard-feature-request-title"
              >
                {t("Title")}
              </FieldLabel>
              <Input
                id="dashboard-feature-request-title"
                placeholder={t("Brief summary of your idea")}
                value={title}
                onChange={(e) =>
                  setValue("title", e.target.value, { shouldValidate: false })
                }
                maxLength={200}
                autoFocus
              />
            </Field>
            <Field>
              <FieldLabel
                htmlFor="dashboard-feature-request-description"
              >
                {t("Description")}
              </FieldLabel>
              <Textarea
                id="dashboard-feature-request-description"
                placeholder={t("Describe the feature in detail...")}
                value={description}
                onChange={(e) =>
                  setValue("description", e.target.value, {
                    shouldValidate: false,
                  })
                }
                rows={4}
                maxLength={2000}
              />
            </Field>
            <Field>
              <FieldLabel
                htmlFor="dashboard-feature-request-priority"
              >
                {t("Priority")}
              </FieldLabel>
              <Select
                value={priority}
                onValueChange={(v) =>
                  setValue(
                    "priority",
                    v as FeatureRequestFormShape["priority"],
                    { shouldValidate: false },
                  )
                }
              >
                <SelectTrigger id="dashboard-feature-request-priority">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">{t("Low")}</SelectItem>
                  <SelectItem value="medium">{t("Medium")}</SelectItem>
                  <SelectItem value="high">{t("High")}</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={handleClose}>
              <X className="h-4 w-4" />
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={!title.trim() || submitting}>
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              {t("Submit")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </Dialog>
  );
};

// ── Bug Report Dialog ───────────────────────────────────────────────

interface BugReportDialogProps {
  open: boolean;
  onClose: () => void;
}

type BugReportFormShape = {
  title: string;
  description: string;
  severity: "low" | "medium" | "high" | "critical";
};

const emptyBugReport: BugReportFormShape = {
  title: "",
  description: "",
  severity: "medium",
};

export const BugReportDialog = ({ open, onClose }: BugReportDialogProps) => {
  const { toast } = useToast();
  const [submitting, setSubmitting] = useState(false);

  const form = useForm<BugReportFormShape, unknown, BugReportInput>({
    resolver: zodResolver(bugReportSchema),
    defaultValues: emptyBugReport,
    mode: "onSubmit",
  });
  const { watch, setValue, handleSubmit, reset } = form;

  const title = watch("title");
  const description = watch("description");
  const severity = watch("severity");

  useEffect(() => {
    if (open) reset(emptyBugReport);
  }, [open, reset]);

  const handleClose = () => {
    reset(emptyBugReport);
    onClose();
  };

  const onSubmit = async (data: BugReportInput) => {
    setSubmitting(true);
    try {
      await submitBugReport({
        title: data.title,
        description: data.description || undefined,
        severity: data.severity,
      });
      toast({
        title: t("Bug report submitted"),
        description: t("Thanks for reporting the issue."),
      });
      handleClose();
    } catch (error) {
      toast({
        title: t("Couldn't submit report"),
        description: toUserFacingRequestError(
          error,
          t("Failed to submit bug report"),
        ),
        variant: "destructive",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const onInvalid = (errors: unknown) => {
    toast({
      title: t("Couldn't submit report"),
      description: getFirstErrorMessage(errors) ?? t("Validation failed"),
      variant: "destructive",
    });
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => !nextOpen && handleClose()}
    >
      <FormDialogShell title={t("Bug Report")}>
        <form
          className="flex h-full flex-col"
          onSubmit={handleSubmit(onSubmit, onInvalid)}
        >
          <div className="space-y-4">
            <Field>
              <FieldLabel
                htmlFor="dashboard-bug-report-title"
              >
                {t("Title")}
              </FieldLabel>
              <Input
                id="dashboard-bug-report-title"
                placeholder={t("Brief summary of the issue")}
                value={title}
                onChange={(e) =>
                  setValue("title", e.target.value, { shouldValidate: false })
                }
                maxLength={200}
                autoFocus
              />
            </Field>
            <Field>
              <FieldLabel
                htmlFor="dashboard-bug-report-description"
              >
                {t("Description")}
              </FieldLabel>
              <Textarea
                id="dashboard-bug-report-description"
                placeholder={t(
                  "Steps to reproduce, expected vs actual behavior...",
                )}
                value={description}
                onChange={(e) =>
                  setValue("description", e.target.value, {
                    shouldValidate: false,
                  })
                }
                rows={4}
                maxLength={2000}
              />
            </Field>
            <Field>
              <FieldLabel
                htmlFor="dashboard-bug-report-severity"
              >
                {t("Severity")}
              </FieldLabel>
              <Select
                value={severity}
                onValueChange={(v) =>
                  setValue("severity", v as BugReportFormShape["severity"], {
                    shouldValidate: false,
                  })
                }
              >
                <SelectTrigger id="dashboard-bug-report-severity">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="low">{t("Low")}</SelectItem>
                  <SelectItem value="medium">{t("Medium")}</SelectItem>
                  <SelectItem value="high">{t("High")}</SelectItem>
                  <SelectItem value="critical">{t("Critical")}</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
          <FormDialogFooter>
            <Button type="button" variant="outline" onClick={handleClose}>
              <X className="h-4 w-4" />
              {t("Cancel")}
            </Button>
            <Button type="submit" disabled={!title.trim() || submitting}>
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Check className="h-4 w-4" />
              )}
              {t("Submit")}
            </Button>
          </FormDialogFooter>
        </form>
      </FormDialogShell>
    </Dialog>
  );
};
