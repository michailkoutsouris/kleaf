import { LoadingSpinner } from "@/components/ui/loading-spinner";
import { t } from "@/lib/i18n";

function Spinner(props: React.ComponentProps<typeof LoadingSpinner>) {
  return <LoadingSpinner role="status" aria-label={t("Loading")} {...props} />;
}

export { Spinner };
