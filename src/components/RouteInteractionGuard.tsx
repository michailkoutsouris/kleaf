import { useLayoutEffect } from "react";
import { useLocation } from "react-router-dom";

const ROUTE_SETTLE_MS = 200;

export function RouteInteractionGuard() {
  const location = useLocation();

  useLayoutEffect(() => {
    const root = document.documentElement;
    window.clearTimeout(window.korvinRouteSettleTimer);

    root.dataset.korvinRouteSettling = "true";
    window.korvinRouteSettleTimer = window.setTimeout(() => {
      delete root.dataset.korvinRouteSettling;
    }, ROUTE_SETTLE_MS);

    return () => {
      window.clearTimeout(window.korvinRouteSettleTimer);
    };
  }, [location.pathname, location.search, location.hash]);

  return null;
}

declare global {
  interface Window {
    korvinRouteSettleTimer?: number;
  }
}
