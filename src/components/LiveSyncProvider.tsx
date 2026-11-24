import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/lib/rpc-api";
import {
  configureRpcScope,
  RpcAuthUnavailableError,
  rpcQuery,
} from "@/lib/rpc-client";
import { useAuth } from "@/context/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { t } from "@/lib/i18n";
import { configureQueryCacheScope } from "@/lib/query-client";
import {
  catchUpScope,
  syncWebSocketUrl,
} from "@/lib/realtime-sync";
import type { SyncScope } from "@/lib/realtime-sync";
import {
  clearDatabaseCapacityOutage,
  isDatabaseCapacityOutageActive,
  subscribeToDatabaseCapacityOutage,
} from "@/lib/database-capacity";

// User-events feed used to be a reactive Convex query; it's now polled over HTTP.
// 15s keeps logout/role-change reasonably prompt without a WebSocket.
const USER_EVENTS_POLL_MS = 15_000;
const DATABASE_RECOVERY_DELAYS_MS = [60_000, 120_000, 300_000, 900_000];

type UserEvent = {
  id: string;
  type: string;
  severity?: string;
  payload?: { organizationName?: string | null } | null;
};

type UserEventPayload = {
  organizationName?: string | null;
} | null | undefined;

const getUserEventLabels = (): Record<
  string,
  { title: string; description?: (payload: UserEventPayload) => string }
> => ({
  role_changed: {
    title: t("Your role changed"),
    description: (payload) =>
      payload?.organizationName
        ? t("Your permissions changed in {{organization}}.").replace(
            "{{organization}}",
            String(payload.organizationName),
          )
        : t("Your organization permissions changed."),
  },
  removed_from_org: {
    title: t("You were removed from an organization"),
    description: (payload) =>
      payload?.organizationName
        ? t("Your access to {{organization}} was removed.").replace(
            "{{organization}}",
            String(payload.organizationName),
          )
        : t("Your organization access was removed."),
  },
  active_org_deleted: {
    title: t("Organization deleted"),
    description: (payload) =>
      payload?.organizationName
        ? t("{{organization}} was deleted.").replace(
            "{{organization}}",
            String(payload.organizationName),
          )
        : t("An organization you were using was deleted."),
  },
  invitation_created: {
    title: t("New invitation"),
    description: (payload) =>
      payload?.organizationName
        ? t("You have been invited to join {{organization}}.").replace(
            "{{organization}}",
            String(payload.organizationName),
          )
        : t("You received a new organization invitation."),
  },
  invitation_cancelled: {
    title: t("Invitation cancelled"),
    description: (payload) =>
      payload?.organizationName
        ? t("An invitation for {{organization}} was cancelled.").replace(
            "{{organization}}",
            String(payload.organizationName),
          )
        : t("An organization invitation was cancelled."),
  },
  invitation_accepted: {
    title: t("Invitation accepted"),
    description: (payload) =>
      payload?.organizationName
        ? t("Your invitation to {{organization}} was accepted.").replace(
            "{{organization}}",
            String(payload.organizationName),
          )
        : t("An invitation was accepted."),
  },
  invitation_rejected: {
    title: t("Invitation declined"),
    description: (payload) =>
      payload?.organizationName
        ? t("Your invitation to {{organization}} was declined.").replace(
            "{{organization}}",
            String(payload.organizationName),
          )
        : t("An invitation was declined."),
  },
});

export function LiveSyncProvider({ children }: { children: ReactNode }) {
  const {
    isAuthenticated,
    activeOrganizationId,
    user,
    logout,
    refreshProfile,
  } = useAuth();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [events, setEvents] = useState<UserEvent[] | undefined>(undefined);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const databaseCapacityOutage = useSyncExternalStore(
    subscribeToDatabaseCapacityOutage,
    isDatabaseCapacityOutageActive,
    () => false,
  );
  const userId = user?.baUserId ?? null;
  const syncScopes = useMemo<SyncScope[]>(() => {
    if (!isAuthenticated || !userId) return [];
    const scopes: SyncScope[] = [{ type: "user", id: userId }];
    if (activeOrganizationId) {
      scopes.unshift({ type: "organization", id: activeOrganizationId });
    }
    return scopes;
  }, [activeOrganizationId, isAuthenticated, userId]);

  useEffect(() => {
    configureRpcScope({ organizationId: activeOrganizationId, userId });
    configureQueryCacheScope({ organizationId: activeOrganizationId, userId });
  }, [activeOrganizationId, userId]);

  useEffect(() => {
    if (!databaseCapacityOutage) return;

    const abortController = new AbortController();
    let timer: number | null = null;
    let attempt = 0;
    const schedule = () => {
      const delay = DATABASE_RECOVERY_DELAYS_MS[
        Math.min(attempt, DATABASE_RECOVERY_DELAYS_MS.length - 1)
      ];
      timer = window.setTimeout(() => void probe(), delay);
      attempt += 1;
    };
    const probe = async () => {
      try {
        const response = await fetch("/api/health/database", {
          credentials: "include",
          cache: "no-store",
          signal: abortController.signal,
        });
        if (response.ok) {
          clearDatabaseCapacityOutage();
          await queryClient.invalidateQueries({ queryKey: ["rpc"] });
          return;
        }
      } catch {
        if (abortController.signal.aborted) return;
      }
      if (!abortController.signal.aborted) schedule();
    };

    schedule();
    return () => {
      abortController.abort();
      if (timer !== null) window.clearTimeout(timer);
    };
  }, [databaseCapacityOutage, queryClient]);

  useEffect(() => {
    if (syncScopes.length === 0 || databaseCapacityOutage) return;

    const abortController = new AbortController();
    const running = new Map<string, Promise<void>>();
    const scopeKey = (scope: SyncScope) => `${scope.type}:${scope.id}`;
    const runCatchUp = (scope: SyncScope) => {
      const key = scopeKey(scope);
      if (running.has(key)) return running.get(key);
      const task = catchUpScope(queryClient, scope, abortController.signal)
        .then(() => undefined)
        .catch((error) => {
          if (
            error instanceof RpcAuthUnavailableError &&
            error.sessionExpired
          ) {
            void logout();
          }
          // Push/poll is an availability optimization. The next scheduled
          // catch-up retries from the same tab-local cursor.
        })
        .finally(() => running.delete(key));
      running.set(key, task);
      return task;
    };

    const runAll = () => {
      for (const scope of syncScopes) void runCatchUp(scope);
    };

    type SocketState = {
      socket: WebSocket | null;
      reconnectTimer: number | null;
      attempts: number;
      closed: boolean;
    };
    const socketStates = new Map<string, SocketState>();

    const connect = (scope: SyncScope, state: SocketState) => {
      if (
        state.closed ||
        typeof WebSocket === "undefined" ||
        (typeof navigator !== "undefined" && !navigator.onLine)
      ) {
        return;
      }
      let socket: WebSocket;
      try {
        socket = new WebSocket(syncWebSocketUrl(scope));
      } catch {
        state.reconnectTimer = window.setTimeout(() => connect(scope, state), 5_000);
        return;
      }
      state.socket = socket;
      socket.addEventListener("open", () => {
        state.attempts = 0;
        void runCatchUp(scope);
      });
      socket.addEventListener("message", (event) => {
        try {
          const message = JSON.parse(String(event.data)) as { type?: string };
          if (message.type === "changes_available") void runCatchUp(scope);
        } catch {
          // Notifications carry no authoritative data; malformed hints can be
          // ignored because polling uses the durable feed.
        }
      });
      socket.addEventListener("close", () => {
        state.socket = null;
        if (state.closed) return;
        const delay = Math.min(15_000, 500 * 2 ** state.attempts);
        state.attempts += 1;
        state.reconnectTimer = window.setTimeout(() => connect(scope, state), delay);
      });
      socket.addEventListener("error", () => socket.close());
    };

    for (const scope of syncScopes) {
      const state: SocketState = {
        socket: null,
        reconnectTimer: null,
        attempts: 0,
        closed: false,
      };
      socketStates.set(scopeKey(scope), state);
      connect(scope, state);
    }

    const interval = window.setInterval(runAll, USER_EVENTS_POLL_MS);
    const onFocus = () => runAll();
    const onVisibility = () => {
      if (document.visibilityState === "visible") runAll();
    };
    const onOnline = () => {
      runAll();
      for (const scope of syncScopes) {
        const state = socketStates.get(scopeKey(scope));
        if (state && !state.socket) connect(scope, state);
      }
    };
    const onCursorHint = () => runAll();
    window.addEventListener("focus", onFocus);
    window.addEventListener("online", onOnline);
    window.addEventListener("korvin:sync-cursor", onCursorHint);
    document.addEventListener("visibilitychange", onVisibility);
    runAll();

    return () => {
      abortController.abort();
      window.clearInterval(interval);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("korvin:sync-cursor", onCursorHint);
      document.removeEventListener("visibilitychange", onVisibility);
      for (const state of socketStates.values()) {
        state.closed = true;
        if (state.reconnectTimer !== null) window.clearTimeout(state.reconnectTimer);
        state.socket?.close();
      }
    };
  }, [databaseCapacityOutage, logout, queryClient, syncScopes]);

  useEffect(() => {
    if (!isAuthenticated) {
      setEvents(undefined);
      seenIdsRef.current = new Set();
      return;
    }
    if (databaseCapacityOutage) return;
    let cancelled = false;
    const poll = async () => {
      try {
        const result = await rpcQuery<UserEvent[]>(api.userEvents.listActive, {}, {
          organizationId: activeOrganizationId,
          userId,
        });
        if (!cancelled) setEvents(result ?? []);
      } catch {
        // transient/session errors handled elsewhere; keep last events
      }
    };
    void poll();
    const interval = window.setInterval(() => void poll(), USER_EVENTS_POLL_MS);
    const onVisibility = () => {
      if (document.visibilityState === "visible") void poll();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [activeOrganizationId, databaseCapacityOutage, isAuthenticated, userId]);

  useEffect(() => {
    if (!events) {
      return;
    }

    const userEventLabels = getUserEventLabels();

    if (seenIdsRef.current.size === 0) {
      seenIdsRef.current = new Set(events.map((event) => String(event.id)));
      return;
    }

    for (const event of events) {
      const eventId = String(event.id);
      if (seenIdsRef.current.has(eventId)) {
        continue;
      }

      seenIdsRef.current.add(eventId);

      if (event.type === "session_revoked") {
        toast({
          title: t("Session ended"),
          description: t("This session was revoked. Please sign in again."),
          variant: "destructive",
        });
        void logout();
        continue;
      }

      const label = userEventLabels[event.type];
      if (label) {
        toast({
          title: label.title,
          description: label.description?.(event.payload ?? null),
          variant:
            event.severity === "destructive"
              ? "destructive"
              : "default",
        });
      }

      if (
        event.type === "invitation_created" ||
        event.type === "invitation_cancelled" ||
        event.type === "invitation_accepted" ||
        event.type === "invitation_rejected"
      ) {
        window.dispatchEvent(new Event("korvin:invitations-changed"));
      }

      if (
        event.type === "role_changed" ||
        event.type === "removed_from_org" ||
        event.type === "active_org_deleted" ||
        event.type === "org_deleted"
      ) {
        void refreshProfile();
      }
    }
  }, [events, logout, refreshProfile, toast]);

  return <>{children}</>;
}
