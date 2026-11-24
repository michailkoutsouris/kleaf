import {
  createContext,
  useContext,
  useEffect,
  useCallback,
  useState,
  useRef,
} from "react";
import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import {
  authClient,
  useSession,
  forceSessionRefresh,
  notifyOrganizationContextChange,
  notifySessionInvalidation,
  subscribeToOrganizationContextChange,
  subscribeToSessionInvalidation,
} from "@/lib/auth-client";
import { useUniversalLoader } from "@/context/UniversalLoaderContext";
import { t } from "@/lib/i18n";
import {
  RpcAuthUnavailableError,
  abortRpcOrganizationScope,
  setRpcScopeContext,
  rpcApi,
  rpcMutation,
  rpcQuery,
  isRpcConfigured,
  createClientMutationId,
} from "@/lib/rpc-client";
import {
  toUserFacingRequestError,
  withRequestTimeout,
} from "@/lib/request-timeout";
import {
  clearOfflineAuthSnapshot,
  readOfflineAuthSnapshot,
  writeOfflineAuthSnapshot,
  type OfflineAuthSnapshot,
} from "@/lib/offline-auth-cache";
import {
  configureQueryCacheScope,
  invalidateOrganizationScope,
  queryClient,
} from "@/lib/query-client";
import {
  clearDatabaseCapacityOutage,
  DATABASE_CAPACITY_EXHAUSTED_CODE,
  DATABASE_CAPACITY_LOGIN_MESSAGE,
  isDatabaseCapacityOutageActive,
  markDatabaseCapacityOutage,
} from "@/lib/database-capacity";

const API_BASE_URL = "/api";
const POST_AUTH_SESSION_GRACE_MS = 8_000;
const RECENT_BOOTSTRAP_DEDUP_WINDOW_MS = 2_500;

/**
 * User shape exposed by AuthContext.
 * Combines Better Auth session data with the app user profile.
 */
export interface AppUser {
  baUserId: string;
  email: string;
  avatarUrl: string | null;
  firstName: string;
  lastName: string;
  theme: string;
  language: string;
  borderRadius: string;
  pinnedOperations: string[];
  preferencesVersion: number;
}

export interface AppOrganization {
  id: string;
  name: string;
  slug: string;
  role: "owner" | "admin" | "editor" | "viewer";
  companyName: string;
  taxId: string;
  gemiNumber: string;
  gemiOffice: string;
  taxOffice: string;
  registryManaged: boolean;
  registrySource?: "gemi";
  businessProfession: string;
  street: string;
  streetNumber: string;
  city: string;
  postalCode: string;
  region: string;
}

interface BootstrapResponse {
  userId?: string;
  email: string;
  first_name?: string;
  last_name?: string;
  theme?: string;
  language?: string;
  borderRadius?: string;
  pinnedOperations?: string[];
  preferencesVersion?: number;
  avatarUrl?: string | null;
  activeOrganizationId?: string | null;
  hasOrganization?: boolean;
  organization?: Partial<AppOrganization> | null;
  organizations?: Array<Partial<AppOrganization>>;
}

type AuthResolution =
  | "resolving"
  | "authenticated"
  | "unauthenticated";

type ServerBootstrapResult =
  | { status: "ok"; profile: BootstrapResponse }
  | { status: "unauthorized" }
  | { status: "error" };

interface AuthContextType {
  user: AppUser | null;
  organization: AppOrganization | null;
  organizations: AppOrganization[];
  activeOrganizationId: string | null;
  loading: boolean;
  isAuthenticated: boolean;
  authResolution: AuthResolution;
  hasOrganization: boolean;
  login: (
    credential: string,
    password: string,
    captchaToken?: string,
  ) => Promise<{
    requireMFA?: boolean;
    success?: boolean;
    error?: string;
  }>;
  logout: () => Promise<void>;
  updateProfile: (data: {
    firstName: string;
    lastName: string;
  }) => Promise<{ success: boolean; error?: string }>;
  updateAvatar: (storageId: string | null) => Promise<{ success: boolean; error?: string }>;
  updatePreferences: (
    theme: string,
    language: string,
    borderRadius?: string,
  ) => Promise<{ success: boolean; error?: string }>;
  changePassword: (
    currentPassword: string,
    newPassword: string,
  ) => Promise<{ success: boolean; error?: string }>;
  switchOrganization: (organizationId: string) => Promise<{ success: boolean; error?: string }>;
  activateOrganization: (organizationId: string) => Promise<{ success: boolean; error?: string }>;
  completeAuthBootstrap: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const navigate = useNavigate();
  const {
    data: session,
    isPending: sessionLoading,
  } = useSession();

  const [user, setUser] = useState<AppUser | null>(null);
  const [organization, setOrganization] = useState<AppOrganization | null>(null);
  const [organizations, setOrganizations] = useState<AppOrganization[]>([]);
  const [activeOrganizationId, setActiveOrganizationId] = useState<string | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  // Generation counter — prevents stale bootstrap responses from a slow Convex
  // query overwriting a fresher REST response (or vice-versa).
  const fetchGenerationRef = useRef(0);
  const [hasOrganization, setHasOrganization] = useState(false);
  const [hasOfflineSession, setHasOfflineSession] = useState(false);
  const [postAuthBootstrapPending, setPostAuthBootstrapPending] = useState(false);
  const { showLoader, hideLoader } = useUniversalLoader();
  const userRef = useRef<AppUser | null>(null);
  const bootstrapFetchPromiseRef = useRef<Promise<void> | null>(null);
  const postAuthBootstrapTimerRef = useRef<number | null>(null);
  const lastBootstrapRef = useRef<{
    userId: string | null;
    completedAt: number;
  }>({
    userId: null,
    completedAt: 0,
  });

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    return () => {
      if (postAuthBootstrapTimerRef.current !== null) {
        window.clearTimeout(postAuthBootstrapTimerRef.current);
      }
    };
  }, []);

  const clearPostAuthBootstrapPending = useCallback(() => {
    if (postAuthBootstrapTimerRef.current !== null) {
      window.clearTimeout(postAuthBootstrapTimerRef.current);
      postAuthBootstrapTimerRef.current = null;
    }
    setPostAuthBootstrapPending(false);
  }, []);

  const markPostAuthBootstrapPending = useCallback(() => {
    if (postAuthBootstrapTimerRef.current !== null) {
      window.clearTimeout(postAuthBootstrapTimerRef.current);
    }
    setPostAuthBootstrapPending(true);
    postAuthBootstrapTimerRef.current = window.setTimeout(() => {
      postAuthBootstrapTimerRef.current = null;
      setPostAuthBootstrapPending(false);
    }, POST_AUTH_SESSION_GRACE_MS);
  }, []);

  const hasResolvedAuthenticatedState = !!user || hasOfflineSession;
  const hasKnownAuthenticatedSession =
    !!session?.user || hasOfflineSession || postAuthBootstrapPending;
  const isBackgroundSessionRefresh =
    sessionLoading && hasResolvedAuthenticatedState;
  const isAuthenticated =
    !!user &&
    (hasKnownAuthenticatedSession || isBackgroundSessionRefresh);
  const loading =
    !postAuthBootstrapPending &&
    ((!hasResolvedAuthenticatedState && sessionLoading) ||
      (!!session?.user &&
        !hasResolvedAuthenticatedState &&
        (profileLoading || !user)));
  const authResolution: AuthResolution = (() => {
    if (
      !postAuthBootstrapPending &&
      ((!hasResolvedAuthenticatedState && sessionLoading) ||
        (!!session?.user &&
          !hasResolvedAuthenticatedState &&
          (profileLoading || !user)))
    ) {
      return "resolving";
    }

    if (isAuthenticated) {
      return "authenticated";
    }

    return "unauthenticated";
  })();

  const clearAuthState = useCallback(() => {
    setRpcScopeContext({ organizationId: null, userId: null });
    configureQueryCacheScope({ organizationId: null, userId: null });
    setUser(null);
    setOrganization(null);
    setOrganizations([]);
    setActiveOrganizationId(null);
    setHasOrganization(false);
  }, []);

  const applyUnauthenticatedState = useCallback(() => {
    clearAuthState();
    clearOfflineAuthSnapshot();
    setHasOfflineSession(false);
    clearPostAuthBootstrapPending();
  }, [clearAuthState, clearPostAuthBootstrapPending]);

  const applyOfflineSnapshot = useCallback((snapshot: OfflineAuthSnapshot) => {
    setRpcScopeContext({
      organizationId: snapshot.activeOrganizationId,
      userId: snapshot.user.baUserId,
    });
    configureQueryCacheScope({
      organizationId: snapshot.activeOrganizationId,
      userId: snapshot.user.baUserId,
    });
    setUser(snapshot.user);
    setOrganization(snapshot.organization);
    setOrganizations(snapshot.organizations);
    setActiveOrganizationId(snapshot.activeOrganizationId);
    setHasOrganization(snapshot.hasOrganization);
    setHasOfflineSession(true);
  }, []);

  const mapOrganization = useCallback((org?: Partial<AppOrganization> | null): AppOrganization | null => {
    if (!org) return null;
    return {
      id: org.id || "",
      name: org.name || "",
      slug: org.slug || "",
      role: (org.role as AppOrganization["role"]) || "viewer",
      companyName: org.companyName || "",
      taxId: org.taxId || "",
      gemiNumber: org.gemiNumber || "",
      gemiOffice: org.gemiOffice || org.taxOffice || "",
      taxOffice: org.taxOffice || "",
      registryManaged: org.registryManaged === true,
      registrySource: org.registrySource === "gemi" ? "gemi" : undefined,
      businessProfession: org.businessProfession || "",
      street: org.street || "",
      streetNumber: org.streetNumber || "",
      city: org.city || "",
      postalCode: org.postalCode || "",
      region: org.region || "",
    };
  }, []);

  const applyBootstrap = useCallback((profile: BootstrapResponse) => {
    const resolvedUserId =
      profile.userId?.trim() ||
      session?.user?.id ||
      userRef.current?.baUserId ||
      "";
    const appUser: AppUser = {
      baUserId: resolvedUserId,
      email: profile.email,
      avatarUrl: profile.avatarUrl || null,
      firstName: profile.first_name || "",
      lastName: profile.last_name || "",
      theme: profile.theme || "light",
      language: profile.language || "el",
      borderRadius: profile.borderRadius || "rounded",
      pinnedOperations: Array.isArray(profile.pinnedOperations)
        ? profile.pinnedOperations
        : [],
      preferencesVersion: Number(profile.preferencesVersion ?? 0),
    };
    // NOTE: Do not call `applyVisualPreferences` here.
    // The inline boot script in `index.html` already applied the cached
    // theme / border-radius / language classes synchronously before React
    // mounted. `UserPreferencesSyncProvider` is responsible for any further
    // DOM updates (cross-tab Convex sync, explicit user changes). Calling
    // `applyVisualPreferences` here with `appUser` — whose theme/language/
    // borderRadius fall back to "light"/"el"/"rounded" when `profile` lacks
    // a stored preferences row — would overwrite the boot script's correct
    // classes with defaults, causing the brief default-flash on every load.
    const nextOrganizations = Array.isArray(profile.organizations)
      ? profile.organizations
          .map((org) => mapOrganization(org))
          .filter((org): org is AppOrganization => Boolean(org))
      : [];
    const nextOrganization = mapOrganization(profile.organization);
    const nextActiveOrganizationId =
      profile.activeOrganizationId || nextOrganization?.id || null;

    setRpcScopeContext({
      organizationId: nextActiveOrganizationId,
      userId: resolvedUserId,
    });
    configureQueryCacheScope({
      organizationId: nextActiveOrganizationId,
      userId: resolvedUserId,
    });

    setUser(appUser);
    setOrganization(nextOrganization);
    setOrganizations(nextOrganizations);
    setActiveOrganizationId(nextActiveOrganizationId);
    setHasOrganization(profile.hasOrganization ?? nextOrganizations.length > 0);
    writeOfflineAuthSnapshot({
      user: appUser,
      organization: nextOrganization,
      organizations: nextOrganizations,
      activeOrganizationId: nextActiveOrganizationId,
      hasOrganization: profile.hasOrganization ?? nextOrganizations.length > 0,
      cachedAt: Date.now(),
    });
    lastBootstrapRef.current = {
      userId: resolvedUserId,
      completedAt: Date.now(),
    };
    setHasOfflineSession(false);
  }, [mapOrganization, session?.user?.id]);

  const applyAvatarUrl = useCallback(
    (avatarUrl: string | null) => {
      const currentUser = userRef.current;
      if (!currentUser) {
        return;
      }

      const nextUser: AppUser = {
        ...currentUser,
        avatarUrl,
      };
      userRef.current = nextUser;
      setUser(nextUser);
      writeOfflineAuthSnapshot({
        user: nextUser,
        organization,
        organizations,
        activeOrganizationId,
        hasOrganization,
        cachedAt: Date.now(),
      });
    },
    [activeOrganizationId, hasOrganization, organization, organizations],
  );

  const fetchServerBootstrap = useCallback(async (): Promise<ServerBootstrapResult> => {
    const res = await fetch(`${API_BASE_URL}/user/context`, {
      credentials: "include",
    });

    if (res.status === 401) {
      applyUnauthenticatedState();
      forceSessionRefresh().catch(() => {});
      return { status: "unauthorized" };
    }

    if (!res.ok) {
      try {
        const body = (await res.json()) as { code?: string };
        if (body.code === DATABASE_CAPACITY_EXHAUSTED_CODE) {
          markDatabaseCapacityOutage();
        }
      } catch {
        // Non-JSON infrastructure responses use the generic error path below.
      }
      return { status: "error" };
    }

    return {
      status: "ok",
      profile: (await res.json()) as BootstrapResponse,
    };
  }, [applyUnauthenticatedState]);

  // On mount, bypass the cookie cache so we get the true session state.
  // This catches sessions revoked while the tab was closed or from another device.
  const initialRefreshDone = useRef(false);
  useEffect(() => {
    if (!initialRefreshDone.current) {
      initialRefreshDone.current = true;
      forceSessionRefresh().catch(() => {});
    }
  }, []);

  useEffect(() => {
    if (session?.user?.id && userRef.current?.baUserId === session.user.id) {
      clearPostAuthBootstrapPending();
    }
  }, [clearPostAuthBootstrapPending, session?.user?.id]);

  /**
   * Fetch the app user profile.
   * @param silent — when true, skip setting profileLoading so the full-page
   *   loader in OnboardingGate does NOT flash. Use for background refreshes
   *   (preference changes, tab refocus, profile edits).
   */
  const fetchProfile = useCallback(async (silent = false) => {
    if (bootstrapFetchPromiseRef.current) {
      return bootstrapFetchPromiseRef.current;
    }

    const fetchPromise = (async () => {
      const generation = ++fetchGenerationRef.current;
      const isStale = () => fetchGenerationRef.current !== generation;
      const preserveExistingState = silent && !!userRef.current;
      const offlineSnapshot = readOfflineAuthSnapshot();
      if (!silent) {
        setProfileLoading(true);
      }
      try {
        if (isRpcConfigured) {
          try {
            const profile = await rpcQuery<BootstrapResponse | null>(
              rpcApi.profiles.getBootstrap,
              {},
            );
            if (isStale()) return;

            if (profile) {
              applyBootstrap(profile);
              return;
            }

            const serverResult = await fetchServerBootstrap();
            if (isStale()) return;
            if (serverResult.status === "ok") {
              applyBootstrap(serverResult.profile);
              return;
            }
            if (serverResult.status === "unauthorized") {
              clearPostAuthBootstrapPending();
              return;
            }

            if (!silent) {
              clearAuthState();
              clearPostAuthBootstrapPending();
            }
            return;
          } catch (error) {
            if (isStale()) return;
            if (isDatabaseCapacityOutageActive()) {
              if (!preserveExistingState) {
                clearAuthState();
                clearPostAuthBootstrapPending();
              }
              return;
            }
            if (!(error instanceof RpcAuthUnavailableError)) {
              console.warn("[convex] Failed to load derived auth state:", error);
            }

            try {
              const serverResult = await fetchServerBootstrap();
              if (isStale()) return;
              if (serverResult.status === "ok") {
                applyBootstrap(serverResult.profile);
                return;
              }
              if (serverResult.status === "unauthorized") {
                clearPostAuthBootstrapPending();
                return;
              }
            } catch {
              // Fall through to normal cleanup below.
            }
          }
        }

        const res = await fetch(`${API_BASE_URL}/user/context`, {
          credentials: "include",
        });
        if (isStale()) return;
        if (res.status === 401) {
          applyUnauthenticatedState();
          setProfileLoading(false);
          forceSessionRefresh().catch(() => {});
          return;
        }
        if (!res.ok) {
          if (preserveExistingState) {
            return;
          }
          clearAuthState();
          clearPostAuthBootstrapPending();
          setProfileLoading(false);
          return;
        }
        const profile = (await res.json()) as BootstrapResponse;
        if (isStale()) return;
        applyBootstrap(profile);
      } catch {
        if (isStale()) return;
        if (
          typeof navigator !== "undefined" &&
          !navigator.onLine &&
          offlineSnapshot
        ) {
          applyOfflineSnapshot(offlineSnapshot);
          return;
        }

        if (!silent) {
          clearAuthState();
          clearPostAuthBootstrapPending();
        }
      } finally {
        if (!isStale()) {
          setProfileLoading(false);
        }
      }
    })().finally(() => {
      bootstrapFetchPromiseRef.current = null;
    });

    bootstrapFetchPromiseRef.current = fetchPromise;
    return fetchPromise;
  }, [
    applyBootstrap,
    applyOfflineSnapshot,
    applyUnauthenticatedState,
    clearPostAuthBootstrapPending,
    clearAuthState,
    fetchServerBootstrap,
  ]);
  

  // When Better Auth session changes, fetch the app profile
  useEffect(() => {
    if (session?.user) {
      const isRecentBootstrapForActiveUser =
        userRef.current?.baUserId === session.user.id &&
        Date.now() - lastBootstrapRef.current.completedAt <
          RECENT_BOOTSTRAP_DEDUP_WINDOW_MS;
      if (isRecentBootstrapForActiveUser) {
        setProfileLoading(false);
        clearPostAuthBootstrapPending();
        return;
      }
      void fetchProfile();
    } else if (!sessionLoading) {
      const offlineSnapshot =
        typeof navigator !== "undefined" && !navigator.onLine
          ? readOfflineAuthSnapshot()
          : null;
      if (offlineSnapshot) {
        applyOfflineSnapshot(offlineSnapshot);
        setProfileLoading(false);
        return;
      }
      clearAuthState();
      setHasOfflineSession(false);
      clearPostAuthBootstrapPending();
      setProfileLoading(false);
    }
  }, [
    applyOfflineSnapshot,
    clearAuthState,
    clearPostAuthBootstrapPending,
    fetchProfile,
    session?.user,
    sessionLoading,
  ]);

  const completeAuthBootstrap = useCallback(async () => {
    markPostAuthBootstrapPending();
    try {
      await fetchProfile();
      void forceSessionRefresh().catch(() => {});
    } catch (error) {
      clearPostAuthBootstrapPending();
      throw error;
    }
  }, [
    clearPostAuthBootstrapPending,
    fetchProfile,
    markPostAuthBootstrapPending,
  ]);

  /**
   * Sign in via Better Auth, then fetch the profile.
   * Accepts email as the credential field.
   */
  const login = useCallback(
    async (
      credential: string,
      password: string,
      captchaToken?: string,
    ): Promise<{
      requireMFA?: boolean;
      success?: boolean;
      error?: string;
    }> => {
      try {
        const fetchOptions = captchaToken
          ? { headers: { "x-captcha-response": captchaToken } }
          : undefined;
        const result = await withRequestTimeout(
          authClient.signIn.email({
            email: credential,
            password,
            fetchOptions,
          }),
          {
            message: t("Sign-in is taking too long. Please try again."),
          },
        );

        if (result.error) {
          // Map raw Better Auth error codes/messages to user-friendly keys
          const rawMsg = (result.error.message || "").toLowerCase();
          const rawCode = (result.error.code || "").toLowerCase();
          if (
            rawCode === DATABASE_CAPACITY_EXHAUSTED_CODE.toLowerCase() ||
            rawMsg.includes("database capacity has been reached")
          ) {
            markDatabaseCapacityOutage();
            return { error: DATABASE_CAPACITY_LOGIN_MESSAGE };
          }
          if (rawMsg.includes("forbidden") || rawCode.includes("forbidden") || rawCode === "invalid_origin") {
            return { error: "Login failed. Please try again." };
          }
          if (
            rawCode === "missing_response" ||
            rawCode === "verification_failed" ||
            rawMsg.includes("captcha") ||
            rawMsg.includes("verification failed")
          ) {
            return { error: "Please complete the security check" };
          }
          return {
            error: result.error.message || "Invalid credentials",
          };
        }

        clearDatabaseCapacityOutage();

        // Check for 2FA redirect
        if ((result.data as Record<string, unknown>)?.twoFactorRedirect) {
          return { requireMFA: true };
        }

        // Successful sign-in — rehydrate the Better Auth session first so
        // the app can render immediately while session revalidation continues
        // in the background.
        await withRequestTimeout(completeAuthBootstrap(), {
          message: t("Loading your account is taking too long. Please try again."),
        });
        return { success: true };
      } catch (err: unknown) {
        const message = toUserFacingRequestError(err, "Login failed");
        return { error: message };
      }
    },
    [completeAuthBootstrap],
  );

  /** Sign out — drop all cached server data so the next user starts clean. */
  const logout = useCallback(async () => {
    queryClient.clear();

    try {
      await authClient.signOut();
    } catch {
      // ignore errors during sign-out
    }
    clearOfflineAuthSnapshot();
    clearAuthState();
    setHasOfflineSession(false);
    document.documentElement.classList.remove("dark");
    document.documentElement.classList.remove("sharp");
    navigate("/login", { replace: true });
  }, [clearAuthState, navigate]);

  // Session invalidation is now handled by LiveSyncProvider via Convex
  // reactive userEvents subscription.

  // ── Convex auth-error revalidation ─────────────────────────────────
  // ConvexErrorBoundary dispatches this event when it catches what looks
  // like an auth/session error. Force a session refresh so the app can
  // redirect to login if the session is truly dead, rather than staying
  // stuck on the "Unable to load" retry screen.
  useEffect(() => {
    const handler = () => {
      void (async () => {
        await forceSessionRefresh().catch(() => {});
        await fetchProfile(true).catch(() => {});
      })();
    };
    window.addEventListener("korvin:convex-auth-error", handler);
    return () => window.removeEventListener("korvin:convex-auth-error", handler);
  }, [fetchProfile]);

  useEffect(() => {
    return subscribeToSessionInvalidation(() => {
      return (async () => {
        await forceSessionRefresh().catch(() => {});
        await fetchProfile(true).catch(() => {});
      })();
    });
  }, [fetchProfile]);

  useEffect(() => {
    return subscribeToOrganizationContextChange((message) => {
      if (!userRef.current || message.userId !== userRef.current.baUserId) {
        return;
      }
      return (async () => {
        const previousOrganizationId = activeOrganizationId;
        if (previousOrganizationId) {
          abortRpcOrganizationScope(previousOrganizationId);
          await invalidateOrganizationScope(queryClient, previousOrganizationId, {
            remove: true,
          });
        }
        setRpcScopeContext({
          organizationId: message.organizationId,
          userId: message.userId,
        });
        configureQueryCacheScope({
          organizationId: message.organizationId,
          userId: message.userId,
        });
        await forceSessionRefresh().catch(() => {});
        await fetchProfile(true).catch(() => {});
      })();
    });
  }, [activeOrganizationId, fetchProfile]);

  // ── Visibility-change revalidation ─────────────────────────────────
  // When the user switches back to this tab, check whether the session
  // is still valid. This catches revocations that happened while the tab
  // was hidden (SSE may have been throttled by the browser).
  useEffect(() => {
    function handleVisibilityChange() {
      if (document.visibilityState !== "visible") return;
      if (!session?.user && !hasOfflineSession) return;

      void (async () => {
        await forceSessionRefresh().catch(() => {
          // If getSession fails entirely (network error), don't log out —
          // the user may just be offline. They'll be caught on next API call.
        });
        await fetchProfile(true).catch(() => {});
      })();
    }
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    };
  }, [fetchProfile, hasOfflineSession, session?.user]);

  useEffect(() => {
    const handleOnline = () => {
      if (!session?.user && !hasOfflineSession) {
        return;
      }

      void (async () => {
        await forceSessionRefresh().catch(() => {});
        await fetchProfile(true).catch(() => {});
      })();
    };

    window.addEventListener("online", handleOnline);
    return () => {
      window.removeEventListener("online", handleOnline);
    };
  }, [fetchProfile, hasOfflineSession, session?.user]);

  /** Update profile fields */
  const updateProfile = useCallback(
    async (data: {
      firstName: string;
      lastName: string;
    }): Promise<{ success: boolean; error?: string }> => {
      try {
        if (isRpcConfigured) {
          const authClientWithUpdateUser = authClient as typeof authClient & {
            updateUser?: (payload: {
              firstName: string;
              lastName: string;
              name: string;
            }) => Promise<unknown>;
          };

          await authClientWithUpdateUser.updateUser?.({
            firstName: data.firstName,
            lastName: data.lastName,
            name: [data.firstName, data.lastName].filter(Boolean).join(" "),
          });
          await fetchProfile(true);
          try {
            await forceSessionRefresh();
          } catch {
            // Non-fatal — Better Auth user data is already updated
          }
          return { success: true };
        }

        const res = await fetch(`${API_BASE_URL}/user/update-profile`, {
          method: "POST",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": createClientMutationId(),
          },
          body: JSON.stringify(data),
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          return {
            success: false,
            error: errData.error || t("Failed to update profile"),
          };
        }
        await fetchProfile(true);
        // Refresh BA session so useSession() reflects updated username/name
        try {
          await forceSessionRefresh();
        } catch {
          // Non-fatal — profile is already updated in business table
        }
        return { success: true };
      } catch {
        return { success: false, error: t("Failed to update profile") };
      }
    },
    [fetchProfile],
  );

  const updateAvatar = useCallback(
    async (
      storageId: string | null,
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        if (isRpcConfigured) {
          const result = await rpcMutation<{ avatarUrl: string | null }>(
            rpcApi.profiles.updateOwnAvatar,
            {
              storageId,
            },
          );
          applyAvatarUrl(result.avatarUrl ?? null);
          void fetchProfile(true).catch(() => undefined);
          void forceSessionRefresh().catch(() => undefined);
          return { success: true };
        }

        return { success: false, error: "Convex is not configured" };
      } catch (error) {
        return {
          success: false,
          error:
            error instanceof Error ? error.message : t("Failed to update avatar"),
        };
      }
    },
    [applyAvatarUrl, fetchProfile],
  );

  /** Update theme/language preferences */
  const updatePreferences = useCallback(
    async (
      theme: string,
      language: string,
      borderRadius?: string,
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        if (isRpcConfigured) {
          await rpcMutation(rpcApi.profiles.updatePreferences, {
            theme,
            language,
            ...(borderRadius !== undefined ? { borderRadius } : {}),
            expectedVersion:
              user?.preferencesVersion && user.preferencesVersion > 0
                ? user.preferencesVersion
                : undefined,
            clientMutationId: crypto.randomUUID(),
          });
          await fetchProfile(true);
          return { success: true };
        }

        const res = await fetch(`${API_BASE_URL}/user/preferences`, {
          method: "PUT",
          credentials: "include",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": createClientMutationId(),
          },
          body: JSON.stringify({ theme, language, ...(borderRadius !== undefined ? { borderRadius } : {}) }),
        });
        if (!res.ok) {
          return { success: false, error: t("Failed to update preferences") };
        }
        await fetchProfile(true);
        return { success: true };
      } catch (err) {
        console.error("[auth] Failed to update preferences:", err);
        return { success: false, error: t("Failed to update preferences") };
      }
    },
    [fetchProfile, user?.borderRadius],
  );

  /** Change password via Better Auth */
  const changePassword = useCallback(
    async (
      currentPassword: string,
      newPassword: string,
    ): Promise<{ success: boolean; error?: string }> => {
      try {
        const result = await authClient.changePassword({
          currentPassword,
          newPassword,
          revokeOtherSessions: true,
        });
        if (result.error) {
          return {
            success: false,
            error: result.error.message || t("Failed to change password"),
          };
        }
        // Refresh session — revokeOtherSessions may have regenerated the token
        try {
          await forceSessionRefresh();
        } catch {
          // Non-fatal — password is already changed
        }
        // Notify other tabs/devices so they log out immediately
        await notifySessionInvalidation("password_changed");
        return { success: true };
      } catch {
        return { success: false, error: t("Failed to change password") };
      }
    },
    [],
  );

  const switchOrganization = useCallback(async (organizationId: string) => {
    showLoader("organization-switch");
    const previousOrganizationId = activeOrganizationId;
    const userId = userRef.current?.baUserId ?? "";
    if (previousOrganizationId) {
      abortRpcOrganizationScope(previousOrganizationId);
    }
    try {
      const targetOrganization = organizations.find(
        (item) => item.id === organizationId,
      );

      await authClient.organization.setActive({
        organizationId: targetOrganization?.id || organizationId,
      });
      setRpcScopeContext({ organizationId, userId });
      configureQueryCacheScope({ organizationId, userId });
      if (previousOrganizationId) {
        await invalidateOrganizationScope(queryClient, previousOrganizationId, {
          remove: true,
        });
      }
      await forceSessionRefresh();
      await fetchProfile();
      if (userId) {
        notifyOrganizationContextChange(organizationId, userId);
      }
      return { success: true };
    } catch (error) {
      setRpcScopeContext({ organizationId: previousOrganizationId, userId });
      configureQueryCacheScope({
        organizationId: previousOrganizationId,
        userId,
      });
      return {
        success: false,
        error: error instanceof Error ? error.message : t("Failed to switch organization"),
      };
    } finally {
      hideLoader("organization-switch");
    }
  }, [activeOrganizationId, fetchProfile, hideLoader, organizations, showLoader]);

  const activateOrganization = useCallback(async (organizationId: string) => {
    showLoader("organization-create-activate");
    const previousOrganizationId = activeOrganizationId;
    const userId = userRef.current?.baUserId ?? "";
    if (previousOrganizationId) {
      abortRpcOrganizationScope(previousOrganizationId);
    }
    try {
      await authClient.organization.setActive({ organizationId });
      setRpcScopeContext({ organizationId, userId });
      configureQueryCacheScope({ organizationId, userId });
      if (previousOrganizationId) {
        await invalidateOrganizationScope(queryClient, previousOrganizationId, {
          remove: true,
        });
      }
      await forceSessionRefresh();
      await fetchProfile();
      if (userId) {
        notifyOrganizationContextChange(organizationId, userId);
      }
      return { success: true };
    } catch (error) {
      setRpcScopeContext({ organizationId: previousOrganizationId, userId });
      configureQueryCacheScope({
        organizationId: previousOrganizationId,
        userId,
      });
      return {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : t("Failed to activate organization"),
      };
    } finally {
      hideLoader("organization-create-activate");
    }
  }, [activeOrganizationId, fetchProfile, hideLoader, showLoader]);

  const refreshProfile = useCallback(async () => {
    await fetchProfile();
  }, [fetchProfile]);

  return (
    <AuthContext.Provider
      value={{
        user,
        organization,
        organizations,
        activeOrganizationId,
        loading,
        isAuthenticated,
        authResolution,
        hasOrganization,
        login,
        logout,
        updateProfile,
        updateAvatar,
        updatePreferences,
        changePassword,
        switchOrganization,
        activateOrganization,
        completeAuthBootstrap,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
};
