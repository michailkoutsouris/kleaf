import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/context/AuthContext";
import { useUniversalLoader } from "@/context/UniversalLoaderContext";
import { useEffect } from "react";

const OnboardingGate = ({ children }: { children: React.ReactNode }) => {
  const { authResolution, hasOrganization } = useAuth();
  const { showLoader, hideLoader } = useUniversalLoader();
  const location = useLocation();
  const shouldBlockForAuthResolution = authResolution === "resolving";

  useEffect(() => {
    if (shouldBlockForAuthResolution) {
      showLoader("auth-bootstrap");
    } else {
      hideLoader("auth-bootstrap");
    }

    return () => {
      hideLoader("auth-bootstrap");
    };
  }, [hideLoader, shouldBlockForAuthResolution, showLoader]);

  if (shouldBlockForAuthResolution) {
    return null;
  }

  if (authResolution === "unauthenticated") {
    return <Navigate to="/login" replace />;
  }

  // Has org but visiting onboarding? Redirect to dashboard
  if (hasOrganization && location.pathname.startsWith("/onboarding")) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
};

export default OnboardingGate;
