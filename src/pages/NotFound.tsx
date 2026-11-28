import { Link, useLocation, useNavigate } from "react-router-dom";
import { useEffect } from "react";
import { ArrowLeft, FileSearch, Home } from "@/components/ui/phosphor-icons";
import { ServicePageShell } from "@/components/services/ServicePageShell";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";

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
      showFatalError
      fatalErrorIcon={<FileSearch />}
      fatalErrorTitle={t("Page not found")}
      fatalErrorDescription={
        <span className="break-all font-mono text-xs">{location.pathname}</span>
      }
      fatalErrorAction={
        <div className="flex flex-wrap justify-center gap-2">
          <Button variant="outline" onClick={() => navigate(-1)}>
            <ArrowLeft />
            {t("Go Back")}
          </Button>
          <Button asChild>
            <Link to="/dashboard">
              <Home />
              {t("Return to Home")}
            </Link>
          </Button>
        </div>
      }
    />
  );
};
export default NotFound;
