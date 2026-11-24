import { useState } from "react";
import { Building2, ArrowRight } from "@/components/ui/phosphor-icons";

import OrganizationCreateDialog from "@/components/OrganizationCreateDialog";
import { EmptyState } from "@/components/ui/state";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";

interface OrganizationRequiredStateProps {
  title?: string;
  description?: string;
}

export default function OrganizationRequiredState({
  title,
  description,
}: OrganizationRequiredStateProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <EmptyState
        className="bg-secondary/25 py-12"
        icon={<Building2 className="h-5 w-5" />}
        title={title || t("Create your organization to unlock this area")}
        description={
          description ||
          t("You are still signed in. Create an organization first to load business data, tables and workflows.")
        }
        action={
          <Button onClick={() => setOpen(true)}>
            <Building2 className="h-4 w-4" />
            {t("Create organization")}
            <ArrowRight className="h-4 w-4" />
          </Button>
        }
      />

      <OrganizationCreateDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
