import { useEffect, useState } from "react";
import { Loader2, RefreshCw, WifiOff } from "@/components/ui/phosphor-icons";

import { Button } from "@/components/ui/button";
import {
  ForceActionDialog,
  ForceActionDialogContent,
  ForceActionDialogDescription,
  ForceActionDialogFooter,
  ForceActionDialogHeader,
  ForceActionDialogTitle,
} from "@/components/ui/force-action-dialog";
import { useUniversalLoader } from "@/context/UniversalLoaderContext";
import { t } from "@/lib/i18n";

function getInitialOnlineState() {
  if (typeof navigator === "undefined") {
    return true;
  }

  return navigator.onLine;
}

export default function OfflineModePrompt() {
  const { reloadWithLoader } = useUniversalLoader();
  const [isOnline, setIsOnline] = useState(getInitialOnlineState);
  const [offlineModeAccepted, setOfflineModeAccepted] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      setOfflineModeAccepted(false);
      setRefreshing(false);
    };

    const handleOffline = () => {
      setIsOnline(false);
      setOfflineModeAccepted(false);
      setRefreshing(false);
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  return (
    <ForceActionDialog
      open={!isOnline && !offlineModeAccepted}
      onOpenChange={() => {}}
    >
      <ForceActionDialogContent className="max-w-xl">
        <ForceActionDialogHeader>
          <ForceActionDialogTitle className="flex items-center gap-2">
            <WifiOff className="h-5 w-5" />
            {t("Connection lost")}
          </ForceActionDialogTitle>
          <ForceActionDialogDescription>
            {t(
              "You can refresh now to try reconnecting, or continue in offline mode using local data.",
            )}
          </ForceActionDialogDescription>
        </ForceActionDialogHeader>

        <div className="space-y-2 text-sm text-muted-foreground">
          <p>
            {t(
              "Business changes cannot be saved while offline. Reconnect before creating, editing, or deleting records.",
            )}
          </p>
          <p>
            {t(
              "Cached data may be stale and will refresh automatically when the connection returns.",
            )}
          </p>
        </div>

        <ForceActionDialogFooter className="gap-2 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={() => setOfflineModeAccepted(true)}
          >
            <WifiOff className="h-4 w-4" />
            {t("Go offline")}
          </Button>
          <Button
            type="button"
            data-dialog-primary=""
            data-dialog-submit=""
            onClick={async () => {
              setRefreshing(true);
              await reloadWithLoader("reload-boundary");
            }}
            disabled={refreshing}
          >
            {refreshing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="h-4 w-4" />
            )}
            {refreshing ? t("Refreshing...") : t("Refresh now")}
          </Button>
        </ForceActionDialogFooter>
      </ForceActionDialogContent>
    </ForceActionDialog>
  );
}
