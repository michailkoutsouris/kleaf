import { useState, useEffect, useCallback, useMemo } from "react";
import { format } from "date-fns";
import { el, enUS } from "date-fns/locale";
import { getLanguage } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DataTableActionsCell,
  DataTableActionsHead,
  DataTableIconActionButton,
} from "@/components/ui/data-table-actions";
import {
  DataTableCodeText,
  DataTableDateText,
  DataTablePlaceholder,
  DataTablePrimaryText,
} from "@/components/ui/data-table-content";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import OrganizationRequiredState from "@/components/OrganizationRequiredState";
import { Badge } from "@/components/ui/badge";
import { FieldLabel } from "@/components/ui/field";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { t } from "@/lib/i18n";
import {
  platformCredentialSchema,
  validateInput,
} from "@/lib/validation";
import {
  Plus,
  RefreshCw,
  Loader2,
  Mail,
  Clock,
  ChevronDown,
  ChevronUp,
  Edit,
  Trash2,
  TestTube,
  AlertTriangle,
  Info,
  FileText,
  X,
  Save,
  ShieldOff,
  Building2,
  Home,
} from "@/components/ui/phosphor-icons";
import { type Booking, getAuthHeaders } from "@/lib/storage";
import { useToast } from "@/hooks/use-toast";
import BookingsTable from "@/components/bookings/BookingsTable";
import BookingDialog from "@/components/bookings/BookingDialog";
import { AnimatedAddIcon } from "@/components/ui/animated-action-icon";
import { useSetPageActions } from "@/context/PageActionsContext";
import { useAuth } from "@/context/AuthContext";
import { useOrgRole } from "@/hooks/useOrgRole";
import { MetricTile } from "@/components/ui/metric-tile";
import { EmptyState } from "@/components/ui/state";
import { StaticModuleIcon } from "@/components/ui/static-module-icon";
import { FormDialogFooter, FormDialogShell } from "@/components/ui/form-dialog-shell";
import { SectionHeader } from "@/components/ui/section-header";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  OPERATION_PAGE_ACCENTS,
  ServicePageInitialSkeleton,
  ServicePageShell,
} from "@/components/services/ServicePageShell";
import { useRpcQuery } from "@/lib/rpc-hooks";
import { api } from "@/lib/rpc-api";

interface PlatformCredential {
  id: string;
  platform: "airbnb" | "booking_com";
  credential_name: string;
  property_id?: string;
  hotel_id?: string;
  ical_url?: string;
  sync_enabled: boolean;
  sync_frequency_hours: number;
  last_used_at?: string;
  created_at: string;
  gmail_sync_enabled?: boolean;
  gmail_sync_interval?: string;
  gmail_last_sync_at?: string;
}

type AccommodationPageMetrics = {
  totalBookings: number;
};

const AccommodationService = () => {
  const { toast } = useToast();
  const { hasOrganization } = useAuth();
  const { canEdit } = useOrgRole();
  const [loadError, setLoadError] = useState<string | null>(null);
  const [bookingDialogOpen, setBookingDialogOpen] = useState(false);
  const [editingBooking, setEditingBooking] = useState<Booking | undefined>(
    undefined
  );

  // Platform credentials state (Booking.com only)
  const [credentials, setCredentials] = useState<PlatformCredential[]>([]);
  const [isCredentialDialogOpen, setIsCredentialDialogOpen] = useState(false);
  const [isCredentialLoading, setIsCredentialLoading] = useState(false);
  const [editingCredential, setEditingCredential] =
    useState<PlatformCredential | null>(null);

  // Gmail integration state (standalone for Airbnb)
  const [gmailConnected, setGmailConnected] = useState(false);
  const [gmailSyncInterval, setGmailSyncInterval] = useState("1hour");
  const [gmailLastSync, setGmailLastSync] = useState<string | null>(null);
  const [isGmailSyncing, setIsGmailSyncing] = useState(false);
  const [disconnectGmailDialogOpen, setDisconnectGmailDialogOpen] = useState(false);
  const [bookingIntegrationOpen, setBookingIntegrationOpen] = useState(false);
  const [airbnbIntegrationOpen, setAirbnbIntegrationOpen] = useState(false);

  const [gmailIntervals] = useState([
    { value: "5min", label: t("Every 5 minutes") },
    { value: "1hour", label: t("Every hour") },
    { value: "3hours", label: t("Every 3 hours") },
    { value: "12hours", label: t("Every 12 hours") },
    { value: "daily", label: t("Daily") },
  ]);

  const [formData, setFormData] = useState({
    platform: "booking_com" as const,
    credential_name: "",
    api_key: "",
    api_secret: "",
    property_id: "",
    hotel_id: "",
    ical_url: "",
    sync_enabled: true,
    sync_frequency_hours: 6,
  });

  // ── Server data (stale-while-revalidate) ────────────────────────────
  const { data: accommodationData, isPending: isLoading } = useRpcQuery(
    api.pageData.getAccommodationPageData,
    {},
    { enabled: hasOrganization },
  ) as { data?: { bookings?: Booking[]; metrics?: AccommodationPageMetrics }; isPending: boolean };

  const bookings = useMemo(
    () => (accommodationData?.bookings ?? []) as Booking[],
    [accommodationData?.bookings],
  );
  const metrics = useMemo<AccommodationPageMetrics>(() => {
    if (accommodationData?.metrics) {
      return accommodationData.metrics as AccommodationPageMetrics;
    }

    return {
      totalBookings: bookings.length,
    };
  }, [accommodationData, bookings.length]);

  const loadCredentials = useCallback(async () => {
    if (!hasOrganization) {
      setCredentials([]);
      setGmailConnected(false);
      setGmailSyncInterval("1hour");
      setGmailLastSync(null);
      return;
    }

    try {
      const headers = getAuthHeaders();

      const response = await fetch("/api/platforms/credentials", {
        headers,
        credentials: "include",
      });

      if (response.ok) {
        const data = (await response.json()) as {
          credentials?: PlatformCredential[];
        };
        // Load Booking.com credentials for display
        setCredentials(
          data.credentials?.filter((c) => c.platform === "booking_com") ||
            []
        );

        // Check for Airbnb credential (used for Gmail)
        const airbnbCred = data.credentials?.find(
          (c) => c.platform === "airbnb"
        );
        if (airbnbCred) {
          setGmailConnected(airbnbCred.gmail_sync_enabled || false);
          setGmailSyncInterval(airbnbCred.gmail_sync_interval || "1hour");
          setGmailLastSync(airbnbCred.gmail_last_sync_at || null);
        }
      }
    } catch (error) {
      console.error("Error loading credentials:", error);
    }
  }, [hasOrganization]);

  useEffect(() => {
    loadCredentials();
  }, [loadCredentials]);

  // Set browser tab title
  useEffect(() => {
    const appName = "LM Korvin";
    const pageTitle = t("Accommodation");
    document.title = `${appName} - ${pageTitle}`;
  }, []);

  useEffect(() => {
    const handleAddBooking = () => {
      setEditingBooking(undefined);
      setBookingDialogOpen(true);
    };
    window.addEventListener("korvin:add-booking", handleAddBooking);
    return () => window.removeEventListener("korvin:add-booking", handleAddBooking);
  }, []);

  // Booking handlers
  const handleAddBooking = () => {
    setEditingBooking(undefined);
    setBookingDialogOpen(true);
  };

  const handleEditBooking = (booking: Booking) => {
    setEditingBooking(booking);
    setBookingDialogOpen(true);
  };

  const handleCloseBookingDialog = () => {
    setBookingDialogOpen(false);
    setEditingBooking(undefined);
  };

  const handleRefresh = async () => {
    await loadCredentials();
  };

  // Platform credential handlers
  const handleAddCredential = () => {
    resetCredentialForm();
    setIsCredentialDialogOpen(true);
  };

  const handleEditCredential = (credential: PlatformCredential) => {
    setEditingCredential(credential);
    setFormData({
      platform: "booking_com", // Always booking_com
      credential_name: credential.credential_name,
      api_key: "",
      api_secret: "",
      property_id: "",
      hotel_id: credential.hotel_id || "",
      ical_url: credential.ical_url || "",
      sync_enabled: credential.sync_enabled,
      sync_frequency_hours: credential.sync_frequency_hours,
    });
    setIsCredentialDialogOpen(true);
  };

  const handleDeleteCredential = async (id: string) => {
    if (!confirm(t("Are you sure you want to delete this credential?"))) return;

    try {
      const headers = getAuthHeaders();
      const response = await fetch(`/api/platforms/credentials/${id}`, {
        method: "DELETE",
        headers,
        credentials: "include",
      });

      if (response.ok) {
        toast({
          title: t("Credential removed"),
          description: t("Credential deleted successfully"),
        });
        loadCredentials();
      } else {
        const error = await response.json();
        toast({
          title: t("Couldn't delete"),
          description: error.error || t("Failed to delete credential"),
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Error deleting credential:", error);
      toast({
        title: t("Couldn't delete"),
        description: t("An unexpected error occurred. Please try again or refresh the page."),
        variant: "destructive",
      });
    }
  };

  const handleTestCredential = async (id: string) => {
    setIsCredentialLoading(true);
    try {
      const headers = getAuthHeaders();
      const response = await fetch(`/api/platforms/credentials/${id}/test`, {
        method: "POST",
        headers,
        credentials: "include",
      });

      const data = await response.json();

      if (response.ok) {
        toast({
          title: t("Connection Test"),
          description: data.message || t("Connection successful!"),
        });
      } else {
        toast({
          title: t("Connection Failed"),
          description: data.error || t("Unable to connect to platform"),
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Error testing credential:", error);
      toast({
        title: t("Couldn't connect"),
        description: t("An unexpected error occurred. Please try again or refresh the page."),
        variant: "destructive",
      });
    } finally {
      setIsCredentialLoading(false);
    }
  };

  const handleSubmitCredential = async (e: React.FormEvent) => {
    e.preventDefault();
    const validation = validateInput(platformCredentialSchema, {
      platform: formData.platform,
      credential_name: formData.credential_name,
      api_key: formData.api_key.trim() || undefined,
      api_secret: formData.api_secret.trim() || undefined,
      property_id: formData.property_id.trim() || undefined,
      hotel_id: formData.hotel_id.trim() || undefined,
      ical_url: formData.ical_url.trim() || undefined,
      sync_enabled: formData.sync_enabled,
      sync_frequency_hours: formData.sync_frequency_hours,
    });
    if (!validation.success) {
      toast({
        title: t("Couldn't save changes"),
        description: validation.error || t("Please review integration details"),
        variant: "destructive",
      });
      return;
    }

    setIsCredentialLoading(true);

    try {
      const headers = getAuthHeaders();
      const url = editingCredential
        ? `/api/platforms/credentials/${editingCredential.id}`
        : "/api/platforms/credentials";

      const response = await fetch(url, {
        method: editingCredential ? "PUT" : "POST",
        headers,
        credentials: "include",
        body: JSON.stringify(validation.data),
      });

      if (response.ok) {
        toast({
          title: t("Credential saved"),
          description: editingCredential
            ? t("Credential updated successfully")
            : t("Credential added successfully"),
        });
        setIsCredentialDialogOpen(false);
        resetCredentialForm();
        loadCredentials();
      } else {
        const error = await response.json();
        toast({
          title: t("Couldn't save changes"),
          description: error.error || t("Failed to save credential"),
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Error saving credential:", error);
      toast({
        title: t("Couldn't save changes"),
        description: t("An unexpected error occurred. Please try again or refresh the page."),
        variant: "destructive",
      });
    } finally {
      setIsCredentialLoading(false);
    }
  };

  const resetCredentialForm = () => {
    setFormData({
      platform: "booking_com",
      credential_name: "",
      api_key: "",
      api_secret: "",
      property_id: "",
      hotel_id: "",
      ical_url: "",
      sync_enabled: true,
      sync_frequency_hours: 6,
    });
    setEditingCredential(null);
  };

  // Standalone Gmail integration handlers (creates Airbnb credential behind the scenes)
  const handleConnectGmail = async () => {
    try {
      const headers = getAuthHeaders();

      // First, check if Airbnb credential exists, if not create one
      const response = await fetch("/api/platforms/credentials", {
        headers,
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error("Failed to load credentials");
      }

      const data = (await response.json()) as {
        credentials?: PlatformCredential[];
      };
      let airbnbCredentialId = data.credentials?.find(
        (c) => c.platform === "airbnb"
      )?.id;

      // Create Airbnb credential if it doesn't exist
      if (!airbnbCredentialId) {
        const createResponse = await fetch("/api/platforms/credentials", {
          method: "POST",
          headers,
          credentials: "include",
          body: JSON.stringify({
            platform: "airbnb",
            credential_name: t("Airbnb Integration"),
            sync_enabled: false,
            sync_frequency_hours: 1,
          }),
        });

        if (!createResponse.ok) {
          throw new Error("Failed to create Airbnb credential");
        }

        const createData = (await createResponse.json()) as {
          id?: string;
          credential?: { id?: string };
        };
        airbnbCredentialId = createData.credential?.id || createData.id;
        if (!airbnbCredentialId) {
          throw new Error("Airbnb credential creation did not return an id");
        }
      }

      // Now initiate Gmail OAuth
      const gmailResponse = await fetch(
        `/api/platforms/credentials/${airbnbCredentialId}/connect-gmail`,
        {
          method: "POST",
          headers,
          credentials: "include",
        }
      );

      if (gmailResponse.ok) {
        const gmailData = (await gmailResponse.json()) as { authUrl?: string };
        const rawAuthUrl = gmailData.authUrl;

        if (typeof rawAuthUrl !== "string") {
          throw new Error("Missing Gmail OAuth redirect URL");
        }

        let oauthUrl: URL;
        try {
          oauthUrl = new URL(rawAuthUrl);
        } catch {
          throw new Error("Invalid Gmail OAuth redirect URL");
        }

        const allowedOAuthHosts = new Set(["accounts.google.com"]);
        if (oauthUrl.protocol !== "https:" || !allowedOAuthHosts.has(oauthUrl.hostname)) {
          toast({
            title: t("Couldn't connect"),
            description: t("Invalid Gmail OAuth redirect URL"),
            variant: "destructive",
          });
          return;
        }

        // External OAuth redirect (not an internal application route).
        window.location.assign(oauthUrl.toString());
      } else {
        const error = await gmailResponse.json();
        toast({
          title: t("Couldn't connect"),
          description: error.error || t("Failed to connect Gmail"),
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Error connecting Gmail:", error);
      toast({
        title: t("Couldn't connect"),
        description: t("An unexpected error occurred. Please try again or refresh the page."),
        variant: "destructive",
      });
    }
  };

  const handleDisconnectGmail = () => {
    setDisconnectGmailDialogOpen(true);
  };

  const confirmDisconnectGmail = async () => {
    setDisconnectGmailDialogOpen(false);
    
    try {
      const headers = getAuthHeaders();

      // Find Airbnb credential
      const response = await fetch("/api/platforms/credentials", {
        headers,
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error("Failed to load credentials");
      }

      const data = (await response.json()) as {
        credentials?: PlatformCredential[];
      };
      const airbnbCredential = data.credentials?.find(
        (c) => c.platform === "airbnb"
      );

      if (!airbnbCredential) {
        throw new Error("Airbnb credential not found");
      }

      const disconnectResponse = await fetch(
        `/api/platforms/credentials/${airbnbCredential.id}/disconnect-gmail`,
        {
          method: "POST",
          headers,
          credentials: "include",
        }
      );

      if (disconnectResponse.ok) {
        toast({
          title: t("Gmail disconnected"),
          description: t("Gmail disconnected successfully"),
        });
        loadCredentials();
      } else {
        const error = await disconnectResponse.json();
        toast({
          title: t("Couldn't disconnect"),
          description: error.error || t("Failed to disconnect Gmail"),
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Error disconnecting Gmail:", error);
      toast({
        title: t("Couldn't disconnect"),
        description: t("An unexpected error occurred. Please try again or refresh the page."),
        variant: "destructive",
      });
    }
  };

  const handleSyncGmail = async () => {
    setIsGmailSyncing(true);
    try {
      const headers = getAuthHeaders();

      // Find Airbnb credential
      const response = await fetch("/api/platforms/credentials", {
        headers,
        credentials: "include",
      });

      if (!response.ok) {
        // Surfaced verbatim in the catch-block toast below, so it is localized.
        throw new Error(t("Failed to load credentials"));
      }

      const data = (await response.json()) as {
        credentials?: PlatformCredential[];
      };
      const airbnbCredential = data.credentials?.find(
        (c) => c.platform === "airbnb"
      );

      if (!airbnbCredential) {
        throw new Error(t("Airbnb credential not found"));
      }

      const syncResponse = await fetch(
        `/api/platforms/credentials/${airbnbCredential.id}/sync-gmail`,
        {
          method: "POST",
          headers,
          credentials: "include",
        }
      );

      if (syncResponse.ok) {
        const syncData = await syncResponse.json();
        toast({
          title: t("Gmail sync completed"),
          description:
            syncData.result?.message || t("Sync completed successfully"),
        });
        loadCredentials();
      } else {
        const error = await syncResponse.json();
        console.error("Gmail sync failed:", error);
        toast({
          title: t("Gmail sync failed"),
          description: error.error || error.details || t("Failed to sync Gmail"),
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Error syncing Gmail:", error);
      toast({
        title: t("Gmail sync failed"),
        description: error instanceof Error ? error.message : t("An unexpected error occurred. Please try again or refresh the page."),
        variant: "destructive",
      });
    } finally {
      setIsGmailSyncing(false);
    }
  };

  const handleUpdateGmailInterval = async (interval: string) => {
    try {
      const headers = getAuthHeaders();

      // Find Airbnb credential
      const response = await fetch("/api/platforms/credentials", {
        headers,
        credentials: "include",
      });

      if (!response.ok) {
        throw new Error("Failed to load credentials");
      }

      const data = (await response.json()) as {
        credentials?: PlatformCredential[];
      };
      const airbnbCredential = data.credentials?.find(
        (c) => c.platform === "airbnb"
      );

      if (!airbnbCredential) {
        throw new Error("Airbnb credential not found");
      }

      const updateResponse = await fetch(
        `/api/platforms/credentials/${airbnbCredential.id}/gmail-sync-interval`,
        {
          method: "PUT",
          headers,
          credentials: "include",
          body: JSON.stringify({ interval }),
        }
      );

      if (updateResponse.ok) {
        toast({
          title: t("Interval updated"),
          description: t("Gmail sync interval updated successfully"),
        });
        loadCredentials();
      } else {
        const error = await updateResponse.json();
        toast({
          title: t("Couldn't save changes"),
          description: error.error || t("Failed to update interval"),
          variant: "destructive",
        });
      }
    } catch (error) {
      console.error("Error updating Gmail interval:", error);
      toast({
        title: t("Couldn't save changes"),
        description: t("An unexpected error occurred. Please try again or refresh the page."),
        variant: "destructive",
      });
    }
  };

  const getPlatformBadge = (platform: string) => {
    const isAirbnb = platform === "airbnb";
    return (
      <Badge variant={isAirbnb ? "default" : "secondary"}>
        {platform === "booking_com" ? t("Booking.com") : t("Airbnb")}
      </Badge>
    );
  };

  const integrationCount = credentials.length + (gmailConnected ? 1 : 0);
  const showFatalError = !isLoading && bookings.length === 0 && Boolean(loadError);
  const showInitialSkeleton = isLoading;

  useSetPageActions(
    hasOrganization && canEdit ? (
      <>
        <Button onClick={handleAddBooking}>
          <AnimatedAddIcon />
          {t("Add Booking")}
        </Button>
      </>
    ) : null
  );

  return (
    <>
      <ServicePageShell
        backgroundClassName={OPERATION_PAGE_ACCENTS.accommodation}
        kicker={t("Manage your accommodation bookings and platform integrations")}
        title={t("Accommodation")}
        description={t(
          "Manage booking data, platform sync and accommodation operations."
        )}
        loadError={loadError}
        onRetry={() => void handleRefresh()}
        showInitialSkeleton={showInitialSkeleton}
        initialSkeleton={
          <ServicePageInitialSkeleton
            metricsCount={4}
            metricsGridClassName="korvin-metric-grid"
            contentHeightClassName="h-[300px]"
          />
        }
        showFatalError={showFatalError}
        fatalErrorTitle={t("Failed to load bookings. Please try again.")}
        fatalErrorDescription={t(
          "Accommodation data and integrations are currently unavailable."
        )}
        fatalErrorIcon={<AlertTriangle className="h-5 w-5" />}
        showEmptyState={!hasOrganization}
        emptyState={
          <OrganizationRequiredState
            description={t(
              "Create your organization first to unlock bookings and platform integrations."
            )}
          />
        }
        metrics={
          <div className="korvin-metric-grid">
            <MetricTile
              title={t("Total Bookings")}
              value={
                <span className="font-mono tabular-nums">
                  {metrics.totalBookings.toLocaleString()}
                </span>
              }
              icon={FileText}
            />
            <MetricTile
              title={t("Active Integrations")}
              value={
                <span className="font-mono tabular-nums">
                  {integrationCount.toLocaleString()}
                </span>
              }
              icon={Mail}
            />
          </div>
        }
      >
        <div>
          <div className="space-y-4">
          <Collapsible
            open={bookingIntegrationOpen}
            onOpenChange={setBookingIntegrationOpen}
          >
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Building2 className="h-5 w-5" aria-hidden="true" />
                    {t("Booking.com Integration")}
                  </CardTitle>
                  <CardDescription className="font-body">
                    {t("Manage Booking.com iCal connections")}
                  </CardDescription>
                </div>
                <CollapsibleTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={
                      bookingIntegrationOpen
                        ? t("Collapse Booking.com Integration")
                        : t("Expand Booking.com Integration")
                    }
                  >
                    {bookingIntegrationOpen ? (
                      <ChevronUp className="h-5 w-5" />
                    ) : (
                      <ChevronDown className="h-5 w-5" />
                    )}
                  </Button>
                </CollapsibleTrigger>
              </CardHeader>
              <CollapsibleContent asChild>
                <CardContent className="space-y-4">
                  <div className="flex justify-end">
                    <Button onClick={handleAddCredential} size="sm">
                      <Plus className="h-4 w-4" />
                      {t("Add Booking.com")}
                    </Button>
                  </div>
                  {credentials.length === 0 ? (
                    <EmptyState
                      density="compact"
                      className="border-0 bg-transparent py-8"
                      title={t("No Booking.com integrations configured")}
                      description={t(
                        "Add a Booking.com iCal feed to sync your reservations"
                      )}
                    />
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>{t("Platform")}</TableHead>
                          <TableHead>{t("Name")}</TableHead>
                          <TableHead>{t("Property ID")}</TableHead>
                          <TableHead>{t("Sync Enabled")}</TableHead>
                          <TableHead>{t("Last Used")}</TableHead>
                          <DataTableActionsHead label={t("Actions")} />
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {credentials.map((credential) => (
                          <TableRow key={credential.id}>
                            <TableCell>
                              {getPlatformBadge(credential.platform)}
                            </TableCell>
                            <TableCell className="font-medium">
                              <DataTablePrimaryText>
                                {credential.credential_name}
                              </DataTablePrimaryText>
                            </TableCell>
                            <TableCell>
                              {credential.property_id || credential.hotel_id ? (
                                <DataTableCodeText className="text-foreground">
                                  {credential.property_id || credential.hotel_id}
                                </DataTableCodeText>
                              ) : (
                                <DataTablePlaceholder>{t("No data")}</DataTablePlaceholder>
                              )}
                            </TableCell>
                            <TableCell>
                              <Badge
                                variant={
                                  credential.sync_enabled ? "default" : "secondary"
                                }
                              >
                                {credential.sync_enabled ? t("Yes") : t("No")}
                              </Badge>
                            </TableCell>
                            <TableCell>
                              {credential.last_used_at ? (
                                <DataTableDateText>
                                  {format(
                                    new Date(credential.last_used_at),
                                    "dd/MM/yyyy, HH:mm:ss",
                                    {
                                      locale: getLanguage() === "el" ? el : enUS,
                                    }
                                  )}
                                </DataTableDateText>
                              ) : (
                                <DataTablePlaceholder>{t("Never")}</DataTablePlaceholder>
                              )}
                            </TableCell>
                            <DataTableActionsCell contentClassName="inline-flex items-center justify-end gap-1">
                                <DataTableIconActionButton
                                  onClick={() => handleTestCredential(credential.id)}
                                  disabled={isCredentialLoading}
                                  aria-label={t("Test Credential")}
                                >
                                  <TestTube className="h-4 w-4" />
                                </DataTableIconActionButton>
                                <DataTableIconActionButton
                                  onClick={() => handleEditCredential(credential)}
                                  aria-label={t("Edit Credential")}
                                >
                                  <Edit className="h-4 w-4" />
                                </DataTableIconActionButton>
                                <DataTableIconActionButton
                                  tone="danger"
                                  onClick={() => handleDeleteCredential(credential.id)}
                                  aria-label={t("Delete Credential")}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </DataTableIconActionButton>
                            </DataTableActionsCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>

          <Collapsible
            open={airbnbIntegrationOpen}
            onOpenChange={setAirbnbIntegrationOpen}
          >
            <Card>
              <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Home className="h-5 w-5" aria-hidden="true" />
                    {t("Airbnb Integration")}
                  </CardTitle>
                  <CardDescription className="font-body">
                    {t(
                      "Connect your Gmail account to automatically parse Airbnb booking confirmation emails"
                    )}
                  </CardDescription>
                </div>
                <CollapsibleTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={
                      airbnbIntegrationOpen
                        ? t("Collapse Airbnb Integration")
                        : t("Expand Airbnb Integration")
                    }
                  >
                    {airbnbIntegrationOpen ? (
                      <ChevronUp className="h-5 w-5" />
                    ) : (
                      <ChevronDown className="h-5 w-5" />
                    )}
                  </Button>
                </CollapsibleTrigger>
              </CardHeader>
              <CollapsibleContent asChild>
                <CardContent className="space-y-4">
                  <div className="space-y-6 rounded-lg border p-4">
                    <div className="flex flex-col items-start justify-between gap-4 min-[900px]:flex-row min-[900px]:items-center">
                      <div className="flex-1">
                        <h4 className="font-semibold">{t("Gmail Account")}</h4>
                        <div className="mt-1 flex items-center gap-2">
                          <Badge variant={gmailConnected ? "default" : "secondary"}>
                            {gmailConnected ? t("Connected") : t("Not connected")}
                          </Badge>
                          {gmailLastSync ? (
                            <span className="flex items-center gap-1 text-sm text-muted-foreground">
                              <Clock className="h-3 w-3" />
                              {t("Last sync")}:{" "}
                              {format(
                                new Date(gmailLastSync),
                                "dd/MM/yyyy, HH:mm:ss",
                                {
                                  locale: getLanguage() === "el" ? el : enUS,
                                }
                              )}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex w-full gap-2 min-[900px]:w-auto">
                        {gmailConnected ? (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={handleSyncGmail}
                              disabled={isGmailSyncing}
                              className="flex-1 min-[900px]:flex-none"
                            >
                              <RefreshCw
                                className={cn(
                                  "mr-2 h-4 w-4",
                                  isGmailSyncing && "animate-spin"
                                )}
                              />
                              {t("Sync Now")}
                            </Button>
                            <Button
                              size="sm"
                              variant="destructive"
                              onClick={handleDisconnectGmail}
                              className="flex-1 min-[900px]:flex-none"
                            >
                              {t("Disconnect")}
                            </Button>
                          </>
                        ) : (
                          <Button
                            size="sm"
                            onClick={handleConnectGmail}
                            className="flex-1 min-[900px]:flex-none"
                          >
                            <Mail className="mr-2 h-4 w-4" />
                            {t("Connect Gmail")}
                          </Button>
                        )}
                      </div>
                    </div>

                    {gmailConnected ? (
                      <div className="space-y-2 border-t pt-2">
                        <Label className="text-sm">{t("Sync Interval")}</Label>
                        <Select
                          value={gmailSyncInterval}
                          onValueChange={handleUpdateGmailInterval}
                        >
                          <SelectTrigger className="w-[200px]">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {gmailIntervals.map((interval) => (
                              <SelectItem
                                key={interval.value}
                                value={interval.value}
                              >
                                {interval.label}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        <p className="text-xs text-muted-foreground">
                          {t(
                            "How often to check for new Airbnb confirmation emails"
                          )}
                        </p>
                      </div>
                    ) : null}

                    <Alert className="border-muted bg-muted/50">
                      <Info className="h-4 w-4" />
                      <AlertTitle className="mb-2">{t("How it works")}</AlertTitle>
                      <AlertDescription>
                        <ul className="mt-2 list-inside list-disc space-y-1.5">
                          <li>
                            {t("Connect your Gmail account using Google OAuth")}
                          </li>
                          <li>
                            {t(
                              "We'll scan for Airbnb confirmation emails automatically"
                            )}
                          </li>
                          <li>
                            {t(
                              "Booking details are extracted and saved to your database"
                            )}
                          </li>
                          <li>
                            {t(
                              "All financial data, guest info, and dates are captured"
                            )}
                          </li>
                        </ul>
                      </AlertDescription>
                    </Alert>
                  </div>
                </CardContent>
              </CollapsibleContent>
            </Card>
          </Collapsible>
          </div>

          <div className="space-y-4 mt-8 section-change">
            <SectionHeader
              title={t("Reservation book")}
            />
            {isLoading ? (
              <Card>
                <CardContent className="py-10">
                  <EmptyState
                    density="compact"
                    className="border-0 bg-transparent py-8"
                    icon={<Loader2 className="h-5 w-5 animate-spin" />}
                    title={t("Loading bookings")}
                    description={t(
                      "Booking records are being prepared."
                    )}
                  />
                </CardContent>
              </Card>
            ) : bookings.length === 0 ? (
              <Card>
                <CardContent className="py-10">
                  <EmptyState
                    icon={<StaticModuleIcon module="accommodation" className="h-10 w-10" />}
                    title={t("No bookings available")}
                    description={t(
                      "Add your first booking or connect integrations to start importing reservations."
                    )}
                    action={
                      canEdit ? (
                        <Button onClick={handleAddBooking}>
                          <Plus className="h-4 w-4" />
                          {t("Add Booking")}
                        </Button>
                      ) : null
                    }
                  />
                </CardContent>
              </Card>
            ) : (
              <BookingsTable
                bookings={bookings}
                onEdit={handleEditBooking}
                onUpdate={() => {}}
                canManage={canEdit}
              />
            )}
          </div>
        </div>
      </ServicePageShell>

        <BookingDialog
          open={bookingDialogOpen}
          onClose={handleCloseBookingDialog}
          booking={editingBooking}
          onUpdate={() => {}}
        />
        <Dialog
          open={isCredentialDialogOpen}
          onOpenChange={setIsCredentialDialogOpen}
        >
          <FormDialogShell
            contentClassName="max-w-2xl"
            title={
              editingCredential
                ? t("Edit Booking.com Integration")
                : t("Add Booking.com Integration")
            }
            description={t("Configure your Booking.com iCal feed settings")}
          >
            <form
              onSubmit={handleSubmitCredential}
              className="space-y-4"
            >
              <div className="space-y-2">
                <FieldLabel htmlFor="credential_name">{t("Integration Name")}</FieldLabel>
                <Input
                  id="credential_name"
                  value={formData.credential_name}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      credential_name: e.target.value,
                    })
                  }
                  placeholder={t(
                    "Enter a friendly name (e.g., Downtown Apartment)"
                  )}
                  required
                />
              </div>

              <div className="space-y-2">
                <FieldLabel htmlFor="hotel_id">{t("Hotel/Property ID")}</FieldLabel>
                <Input
                  id="hotel_id"
                  value={formData.hotel_id}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      hotel_id: e.target.value,
                    })
                  }
                  placeholder={t("Enter Booking.com hotel ID")}
                />
              </div>

              <div className="space-y-2">
                <FieldLabel htmlFor="ical_url">{t("iCal Feed URL")}</FieldLabel>
                <Textarea
                  id="ical_url"
                  value={formData.ical_url}
                  onChange={(e) =>
                    setFormData({ ...formData, ical_url: e.target.value })
                  }
                  placeholder={t("Enter iCal feed URL for calendar sync")}
                  rows={2}
                  required
                />
                <p className="text-xs text-muted-foreground">
                  {t(
                    "Get this from your Booking.com extranet under Calendar sync"
                  )}
                </p>
              </div>

              <div className="flex items-center justify-between">
                <Label htmlFor="sync_enabled">{t("Enable Auto-Sync")}</Label>
                <Switch
                  id="sync_enabled"
                  checked={formData.sync_enabled}
                  onCheckedChange={(checked) =>
                    setFormData({ ...formData, sync_enabled: checked })
                  }
                />
              </div>

              <div className="space-y-2">
                <FieldLabel htmlFor="sync_frequency">
                  {t("Sync Frequency (hours)")}
                </FieldLabel>
                <Input
                  id="sync_frequency"
                  type="number"
                  min="1"
                  max="168"
                  value={formData.sync_frequency_hours}
                  onChange={(e) =>
                    setFormData({
                      ...formData,
                      sync_frequency_hours: parseInt(e.target.value) || 6,
                    })
                  }
                />
              </div>

              <FormDialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setIsCredentialDialogOpen(false)}
                >
                  <X className="h-4 w-4" />
                  {t("Cancel")}
                </Button>
                <Button
                  type="submit"
                  disabled={isCredentialLoading}
                >
                  {isCredentialLoading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Save className="h-4 w-4" />
                  )}
                  {isCredentialLoading ? t("Saving...") : t("Save")}
                </Button>
              </FormDialogFooter>
            </form>
          </FormDialogShell>
        </Dialog>

        {/* Disconnect Gmail Confirmation Dialog */}
        <AlertDialog
          open={disconnectGmailDialogOpen}
          onOpenChange={setDisconnectGmailDialogOpen}
        >
          <AlertDialogContent className="w-full max-w-full sm:max-w-lg">
            <AlertDialogHeader>
              <div className="flex gap-4">
                <div className="flex-shrink-0">
                  <AlertTriangle className="h-6 w-6 korvin-dialog-danger-icon" />
                </div>
                <div className="flex-1">
                  <AlertDialogTitle>
                    {t("Are you sure you want to disconnect Gmail?")}
                  </AlertDialogTitle>
                  <AlertDialogDescription className="mt-2">
                    {t("This will stop automatic email syncing.")}
                  </AlertDialogDescription>
                </div>
              </div>
            </AlertDialogHeader>
            <div className="flex flex-col sm:flex-row justify-end gap-3 pt-4">
              <AlertDialogCancel className="w-full sm:w-auto">
                <X className="h-4 w-4" />
                {t("Cancel")}
              </AlertDialogCancel>
              <AlertDialogAction
                onClick={confirmDisconnectGmail}
                className="w-full sm:w-auto"
                variant="destructive"
              >
                <ShieldOff className="h-4 w-4" />
                {t("Disconnect")}
              </AlertDialogAction>
            </div>
          </AlertDialogContent>
        </AlertDialog>
    </>
  );
};

export default AccommodationService;
