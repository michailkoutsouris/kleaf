import { Link, useLocation, useNavigate } from "react-router-dom";
import { useEffect } from "react";
import { ArrowLeftIcon, FileMagnifyingGlassIcon, HouseIcon } from "@/components/ui/phosphor-icons";
import { ServicePageShell } from "@/components/services/ServicePageShell";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { ZeroState } from "@/components/ui/state";

/** An address the app has no page for: says so inside the shell, with the two ways out. */
const NotFound = () => {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    console.error(
      "404 Error: User attempted to access non-existent route:",
      location.pathname
    );
  }, [location.pathname]);

  return (
    <ServicePageShell
      title={t("Page not found")}
      width="narrow"
    >
      <ZeroState
        icon={<FileMagnifyingGlassIcon />}
        title={t("Page not found")}
        description={<span className="break-all font-mono text-xs">{location.pathname}</span>}
        action={
          <>
            <Button variant="outline" onClick={() => navigate(-1)}>
              <ArrowLeftIcon />
              {t("Go Back")}
            </Button>
            <Button asChild>
              <Link to="/dashboard">
                <HouseIcon />
                {t("Return to Home")}
              </Link>
            </Button>
          </>
        }
      />
    </ServicePageShell>
  );
};
export default NotFound;
