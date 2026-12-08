import { Alert } from "@/components/ui/alert";
import { WarningCircleIcon } from "@/components/ui/phosphor-icons";
import { t } from "@/lib/i18n";

interface ExternalChangeBannerProps {
  className?: string;
}

export const ExternalChangeBanner = ({ className }: ExternalChangeBannerProps) => (
  <Alert tone="warning" className={className}>
    <WarningCircleIcon />
    <div>{t("This record was modified by another session. Close and reopen to see the latest data.")}</div>
  </Alert>
);
