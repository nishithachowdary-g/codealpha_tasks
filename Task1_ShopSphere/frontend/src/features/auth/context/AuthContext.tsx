import { QueryClientContext, type QueryClient } from "@tanstack/react-query";
import { useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { queryClient } from "@/app/queryClient";
import {
  fetchCurrentUser,
  loginUser,
  logoutUser,
  registerUser,
  type LoginPayload,
  type RegisterPayload,
} from "@/features/auth/api/authApi";
import { AuthContext, type AuthContextValue } from "@/features/auth/context/useAuth";
import { refreshAccessToken, setAccessToken } from "@/lib/apiClient";
import type { User } from "@/types/api";

const USER_SCOPED_QUERY_KEYS = [
  ["order"],
  ["orders"],
  ["checkout"],
  ["auth"],
  ["cart"],
  ["wishlist"],
  ["admin"],
] as const;

function clearUserScopedQueries(targetClient: QueryClient) {
  for (const queryKey of USER_SCOPED_QUERY_KEYS) {
    targetClient.removeQueries({ queryKey });
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const activeQueryClient = useContext(QueryClientContext) ?? queryClient;
  const [user, setUser] = useState<User | null>(null);
  const [isInitializing, setIsInitializing] = useState(true);

  useEffect(() => {
    let active = true;
    async function bootstrapSession() {
      try {
        const token = await refreshAccessToken();
        if (token && active) {
          const me = await fetchCurrentUser();
          if (active) setUser(me);
        }
      } catch {
        if (active) {
          clearUserScopedQueries(activeQueryClient);
          setAccessToken(null);
          setUser(null);
        }
      } finally {
        if (active) setIsInitializing(false);
      }
    }
    void bootstrapSession();
    return () => {
      active = false;
    };
  }, [activeQueryClient]);

  const login = useCallback(
    async (payload: LoginPayload) => {
      const res = await loginUser(payload);
      // Evict any prior user's cached queries synchronously before activating the new session.
      clearUserScopedQueries(activeQueryClient);
      setAccessToken(res.access);
      setUser(res.user);
      return res.user;
    },
    [activeQueryClient],
  );

  const register = useCallback(
    async (payload: RegisterPayload) => {
      const res = await registerUser(payload);
      clearUserScopedQueries(activeQueryClient);
      setAccessToken(res.access);
      setUser(res.user);
      return res.user;
    },
    [activeQueryClient],
  );

  const logout = useCallback(async () => {
    try {
      await logoutUser();
    } finally {
      clearUserScopedQueries(activeQueryClient);
      setAccessToken(null);
      setUser(null);
    }
  }, [activeQueryClient]);

  const refreshUser = useCallback(async () => {
    const me = await fetchCurrentUser();
    setUser(me);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({ user, isInitializing, login, register, logout, refreshUser }),
    [user, isInitializing, login, register, logout, refreshUser],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
