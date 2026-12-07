import { useLayoutEffect } from "react";
import { useLocation } from "react-router-dom";

const ROUTE_SETTLE_MS = 200;

export function RouteInteractionGuard() {
  const location = useLocation();

  useLayoutEffect(() => {
    const root = document.documentElement;
    window.clearTimeout(window.kleafRouteSettleTimer);

    root.dataset.kleafRouteSettling = "true";
    window.kleafRouteSettleTimer = window.setTimeout(() => {
      delete root.dataset.kleafRouteSettling;
    }, ROUTE_SETTLE_MS);

    return () => {
      window.clearTimeout(window.kleafRouteSettleTimer);
    };
  }, [location.pathname, location.search, location.hash]);

  return null;
}

declare global {
  interface Window {
    kleafRouteSettleTimer?: number;
  }
}
