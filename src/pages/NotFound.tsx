import { Link, useLocation, useNavigate } from "react-router-dom";
import { useEffect } from "react";
import { ArrowLeft } from "@/components/ui/phosphor-icons";
import PageTransition from "@/components/PageTransition";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";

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
    <PageTransition>
      <div className="flex min-h-screen items-center justify-center bg-background">
        <div className="korvin-panel max-w-md p-8 text-center shadow-sm">
          <p className="korvin-kicker">LM Korvin</p>
          <h1 className="mt-2 text-6xl font-heading">404</h1>
          <p className="mt-3 text-sm text-muted-foreground">
            {t("Oops! Page not found")}
          </p>
          <p className="mt-1 text-xs text-muted-foreground/60 font-mono break-all">
            {location.pathname}
          </p>
          <div className="mt-6 flex items-center justify-center gap-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate(-1)}
            >
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              {t("Go Back")}
            </Button>
            <Button asChild size="sm">
              <Link to="/dashboard">{t("Return to Home")}</Link>
            </Button>
          </div>
        </div>
      </div>
    </PageTransition>
  );
};
export default NotFound;
