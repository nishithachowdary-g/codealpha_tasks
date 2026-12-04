import { create } from 'zustand'
import {
  loginRequest,
  logoutRequest,
  refreshTokenRequest,
  registerRequest,
  setAuthSessionAdapter,
  type LoginPayload,
  type RegisterPayload,
} from '../lib/api'
import { isTokenExpired, parseJwtClaims, type AuthUserClaims } from '../lib/jwt'

export const ACCESS_TOKEN_KEY = 'relay_access_token'
export const REFRESH_TOKEN_KEY = 'relay_refresh_token'
const LEGACY_TOKEN_KEY = 'relay_jwt'

function safeGetStorage(key: string): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

function safeSetStorage(key: string, value: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Ignore storage quota / privacy-mode errors
  }
}

function safeRemoveStorage(key: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return
  try {
    window.localStorage.removeItem(key)
  } catch {
    // Ignore storage errors
  }
}

function computeAuthenticated(
  accessToken: string | null,
  refreshToken: string | null,
  user: AuthUserClaims | null,
): boolean {
  if (!user || !accessToken) return false
  if (!isTokenExpired(accessToken, 0)) return true
  return Boolean(refreshToken && !isTokenExpired(refreshToken, 0))
}

function loadInitialSession(): {
  accessToken: string | null
  refreshToken: string | null
  user: AuthUserClaims | null
  isAuthenticated: boolean
} {
  const rawAccess = safeGetStorage(ACCESS_TOKEN_KEY) ?? safeGetStorage(LEGACY_TOKEN_KEY)
  const rawRefresh = safeGetStorage(REFRESH_TOKEN_KEY)
  const user = parseJwtClaims(rawAccess)

  if (!rawAccess || !user) {
    safeRemoveStorage(ACCESS_TOKEN_KEY)
    safeRemoveStorage(REFRESH_TOKEN_KEY)
    safeRemoveStorage(LEGACY_TOKEN_KEY)
    return {
      accessToken: null,
      refreshToken: null,
      user: null,
      isAuthenticated: false,
    }
  }

  const isAuthenticated = computeAuthenticated(rawAccess, rawRefresh, user)
  if (!isAuthenticated) {
    safeRemoveStorage(ACCESS_TOKEN_KEY)
    safeRemoveStorage(REFRESH_TOKEN_KEY)
    safeRemoveStorage(LEGACY_TOKEN_KEY)
    return {
      accessToken: null,
      refreshToken: null,
      user: null,
      isAuthenticated: false,
    }
  }

  return {
    accessToken: rawAccess,
    refreshToken: rawRefresh,
    user,
    isAuthenticated: true,
  }
}

export interface AuthState {
  accessToken: string | null
  refreshToken: string | null
  user: AuthUserClaims | null
  isAuthenticated: boolean
  isRefreshing: boolean
  sessionMessage: string | null
  setTokens: (access: string, refresh: string | null) => void
  login: (payload: LoginPayload) => Promise<void>
  register: (payload: RegisterPayload) => Promise<void>
  refreshSession: () => Promise<string | null>
  ensureValidAccessToken: () => Promise<string | null>
  logout: (reason?: string) => void
  logoutSession: () => Promise<void>
  clearSessionMessage: () => void
  hydrateFromStorage: () => void
}

let activeRefreshPromise: Promise<string | null> | null = null
let activeLogoutPromise: Promise<void> | null = null

const initial = loadInitialSession()

export const useAuthStore = create<AuthState>((set, get) => ({
  accessToken: initial.accessToken,
  refreshToken: initial.refreshToken,
  user: initial.user,
  isAuthenticated: initial.isAuthenticated,
  isRefreshing: false,
  sessionMessage: null,

  setTokens: (access, refresh) => {
    const claims = parseJwtClaims(access)
    if (!claims) {
      get().logout('Received invalid authentication token.')
      throw new Error('Received invalid authentication token')
    }

    safeSetStorage(ACCESS_TOKEN_KEY, access)
    safeRemoveStorage(LEGACY_TOKEN_KEY)
    if (refresh) {
      safeSetStorage(REFRESH_TOKEN_KEY, refresh)
    } else {
      safeRemoveStorage(REFRESH_TOKEN_KEY)
    }

    set({
      accessToken: access,
      refreshToken: refresh,
      user: claims,
      isAuthenticated: computeAuthenticated(access, refresh, claims),
      sessionMessage: null,
    })
  },

  login: async (payload) => {
    const data = await loginRequest(payload)
    get().setTokens(data.access, data.refresh)
  },

  register: async (payload) => {
    const data = await registerRequest(payload)
    get().setTokens(data.access, data.refresh)
  },

  refreshSession: async () => {
    if (activeRefreshPromise) {
      return activeRefreshPromise
    }

    const currentRefresh = get().refreshToken
    if (!currentRefresh || isTokenExpired(currentRefresh, 0)) {
      get().logout('Your session has expired. Please sign in again.')
      return null
    }

    set({ isRefreshing: true })

    activeRefreshPromise = (async () => {
      try {
        const data = await refreshTokenRequest(currentRefresh)
        const nextRefresh = data.refresh ?? currentRefresh
        get().setTokens(data.access, nextRefresh)
        return data.access
      } catch {
        get().logout('Your session has expired. Please sign in again.')
        return null
      } finally {
        set({ isRefreshing: false })
        activeRefreshPromise = null
      }
    })()

    return activeRefreshPromise
  },

  ensureValidAccessToken: async () => {
    const { accessToken, refreshToken } = get()

    if (accessToken && !isTokenExpired(accessToken)) {
      return accessToken
    }

    if (refreshToken && !isTokenExpired(refreshToken, 0)) {
      return get().refreshSession()
    }

    if (accessToken || refreshToken) {
      get().logout('Your session has expired. Please sign in again.')
    }

    return null
  },

  logout: (reason) => {
    safeRemoveStorage(ACCESS_TOKEN_KEY)
    safeRemoveStorage(REFRESH_TOKEN_KEY)
    safeRemoveStorage(LEGACY_TOKEN_KEY)
    set({
      accessToken: null,
      refreshToken: null,
      user: null,
      isAuthenticated: false,
      isRefreshing: false,
      sessionMessage: reason ?? null,
    })
  },

  logoutSession: async () => {
    if (activeLogoutPromise) {
      return activeLogoutPromise
    }

    const { accessToken, refreshToken } = get()

    activeLogoutPromise = (async () => {
      try {
        if (accessToken && refreshToken && !isTokenExpired(accessToken, 0)) {
          await logoutRequest(accessToken, refreshToken)
        }
      } catch {
        // Always clear local credentials even if server logout fails
      } finally {
        get().logout()
        activeLogoutPromise = null
      }
    })()

    return activeLogoutPromise
  },

  clearSessionMessage: () => set({ sessionMessage: null }),

  hydrateFromStorage: () => {
    const reloaded = loadInitialSession()
    set({
      accessToken: reloaded.accessToken,
      refreshToken: reloaded.refreshToken,
      user: reloaded.user,
      isAuthenticated: reloaded.isAuthenticated,
    })
  },
}))

setAuthSessionAdapter({
  ensureValidAccessToken: () => useAuthStore.getState().ensureValidAccessToken(),
  refreshSession: () => useAuthStore.getState().refreshSession(),
  hasRefreshToken: () => Boolean(useAuthStore.getState().refreshToken),
  logout: (reason) => useAuthStore.getState().logout(reason),
})
