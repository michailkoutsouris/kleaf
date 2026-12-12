import { Link, useLocation, useNavigate } from "react-router-dom";
import { DASHBOARD_PATH } from "@/lib/modules";
import { ArrowLeftIcon, FileMagnifyingGlassIcon, HouseIcon } from "@/components/ui/phosphor-icons";
import { ServicePageShell } from "./ServicePageShell";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";
import { ZeroState } from "@/components/ui/state";
import { Code } from "@/components/ui/figure";

/** An address the app has no page for: says so inside the shell, with the two ways out. */
const NotFound = () => {
  const location = useLocation();
  const navigate = useNavigate();

  return (
    <ServicePageShell
      title={t("Page not found")}
      width="narrow"
    >
      <ZeroState
        icon={<FileMagnifyingGlassIcon />}
        title={t("Page not found")}
        description={<Code className="break-all text-xs">{location.pathname}</Code>}
        action={
          <>
            <Button variant="outline" onClick={() => navigate(-1)}>
              <ArrowLeftIcon />
              {t("Go Back")}
            </Button>
            <Button asChild>
              <Link to={DASHBOARD_PATH}>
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
