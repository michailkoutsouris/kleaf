import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ChevronsUpDown,
  Loader2,
  Settings,
} from "@/components/ui/phosphor-icons";

import OrganizationCreateDialog from "@/components/OrganizationCreateDialog";
import {
  AnimatedAddIcon,
  AnimatedIcon,
} from "@/components/ui/animated-action-icon";
import {
  PremiumFeatureBadge,
  usePremiumFeatureAccess,
} from "@/components/billing/PremiumFeatureBadge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";

const ROLE_LABELS: Record<string, string> = {
  owner: "Owner",
  admin: "Admin",
  editor: "Editor",
  viewer: "Viewer",
};

export default function OrganizationSwitcher() {
  const navigate = useNavigate();
  const { toast } = useToast();
  const {
    organization,
    organizations,
    activeOrganizationId,
    switchOrganization,
  } = useAuth();
  const [switchingTo, setSwitchingTo] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const { hasFeature, isResolved: entitlementsResolved } = usePremiumFeatureAccess();

  const canOpenSettings = organization?.role === "owner" || organization?.role === "admin";
  const hasOrganizations = organizations.length > 0;
  const additionalOrganizationLocked =
    hasOrganizations && entitlementsResolved && !hasFeature("multiOrg");
  const switchableOrganizations = organizations.filter((item) => item.id !== activeOrganizationId);

  const currentLabel = useMemo(() => {
    if (!hasOrganizations) {
      return {
        kicker: t("No organization yet"),
        title: t("Create organization"),
      };
    }

    return {
      kicker: organization?.taxId || t(ROLE_LABELS[organization?.role || "viewer"] || "Viewer"),
      title: organization?.companyName || organization?.name || t("Organization"),
    };
  }, [hasOrganizations, organization]);

  const handleOrganizationSwitch = async (organizationId: string) => {
    if (!organizationId || organizationId === activeOrganizationId) {
      return;
    }

    setSwitchingTo(organizationId);
    const result = await switchOrganization(organizationId);
    setSwitchingTo(null);

    if (!result.success) {
      toast({
        title: t("Couldn't save changes"),
        description: result.error || t("Failed to switch organization"),
        variant: "destructive",
      });
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="outline"
          className="h-10 w-full min-w-0 max-w-full justify-between gap-2 overflow-hidden border-transparent bg-transparent px-2.5 text-left sm:w-auto sm:max-w-[16rem] sm:px-3 md:max-w-[18rem] lg:max-w-[22rem] xl:max-w-[24rem]"
        >
          <div className="flex min-w-0 flex-1 flex-col justify-center text-left">
            <p className="korvin-kicker hidden truncate leading-none sm:block">
              {currentLabel.kicker}
            </p>
            <p className="truncate text-sm font-medium leading-tight">
              {currentLabel.title}
            </p>
          </div>
          <ChevronsUpDown className="h-4 w-4 shrink-0 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="max-h-[min(80vh,32rem)] w-[min(100vw-1rem,24rem)] max-w-[24rem] overflow-y-auto sm:w-[24rem]"
      >
        <DropdownMenuLabel>{t("Organization")}</DropdownMenuLabel>

        {hasOrganizations ? (
          <div className="px-2 pb-2">
            <div className="rounded-md border border-border bg-background px-3 py-2">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">
                    {organization?.companyName || organization?.name}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {organization?.taxId || organization?.slug || t("Active organization")}
                  </p>
                </div>
                {organization?.role ? (
                  <Badge variant="secondary" className="shrink-0">
                    {t(ROLE_LABELS[organization.role] || organization.role)}
                  </Badge>
                ) : null}
              </div>
            </div>
          </div>
        ) : (
          <div className="px-2 pb-2">
            <div className="rounded-md border border-dashed border-border bg-secondary/20 px-3 py-3 text-sm text-muted-foreground">
              {t("You can keep browsing the app shell, but you need an organization before business data can load.")}
            </div>
          </div>
        )}

        {switchableOrganizations.length > 0 ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t("Switch organization")}</DropdownMenuLabel>
            {switchableOrganizations.map((item) => {
              return (
                <DropdownMenuItem
                  key={item.id}
                  className="items-start py-2.5"
                  disabled={switchingTo === item.id}
                  onClick={() => void handleOrganizationSwitch(item.id)}
                >
                  <div className="flex min-w-0 flex-1 items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{item.companyName || item.name}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {item.taxId || item.slug || t(ROLE_LABELS[item.role] || item.role)}
                      </p>
                    </div>
                    {switchingTo === item.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  </div>
                </DropdownMenuItem>
              );
            })}
          </>
        ) : null}

        <DropdownMenuSeparator />

        <DropdownMenuItem
          data-icon-target="true"
          onClick={() => {
            if (additionalOrganizationLocked) {
              navigate("/settings/billing");
              return;
            }
            setCreateOpen(true);
          }}
        >
          <AnimatedAddIcon />
          <span>{t("Create new organization")}</span>
          {additionalOrganizationLocked ? (
            <PremiumFeatureBadge feature="multiOrg" className="ml-auto" />
          ) : null}
        </DropdownMenuItem>

        {canOpenSettings ? (
          <DropdownMenuItem
            data-icon-target="true"
            onClick={() => navigate("/settings/organization")}
          >
            <AnimatedIcon icon={Settings} className="h-4 w-4" />
            {t("Organization Settings")}
          </DropdownMenuItem>
        ) : null}

        {!hasOrganizations ? (
          <div className="px-2 pt-2 text-xs text-muted-foreground">
            {t("You stay logged in even without an organization.")}
          </div>
        ) : null}
      </DropdownMenuContent>

      <OrganizationCreateDialog open={createOpen} onOpenChange={setCreateOpen} />
    </DropdownMenu>
  );
}
