import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { authorizedFetch } from '../lib/api'
import { createTestJwt } from '../test/jwtHelper'
import { ACCESS_TOKEN_KEY, REFRESH_TOKEN_KEY, useAuthStore } from './authStore'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('authStore and API integration', () => {
  const futureExp = Math.floor(Date.now() / 1000) + 3600
  const expiredExp = Math.floor(Date.now() / 1000) - 60

  beforeEach(() => {
    localStorage.clear()
    useAuthStore.getState().logout()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('registers via POST /api/register/ with password1 & password2 and stores tokens', async () => {
    const access = createTestJwt({ userId: '10', username: 'alice', role: 'attendee', exp: futureExp })
    const refresh = createTestJwt({ userId: '10', username: 'alice', role: 'attendee', exp: futureExp + 86400 })

    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse({ user: { id: 10, username: 'alice', email: 'alice@example.com', role: 'attendee' }, access, refresh }, 201),
    )
    vi.stubGlobal('fetch', fetchMock)

    await useAuthStore.getState().register({
      username: 'alice',
      email: 'alice@example.com',
      password1: 'StrongPass#2026',
      password2: 'StrongPass#2026',
    })

    expect(fetchMock).toHaveBeenCalledWith('/api/register/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'alice',
        email: 'alice@example.com',
        password1: 'StrongPass#2026',
        password2: 'StrongPass#2026',
      }),
    })

    const state = useAuthStore.getState()
    expect(state.isAuthenticated).toBe(true)
    expect(state.accessToken).toBe(access)
    expect(state.refreshToken).toBe(refresh)
    expect(state.user).toEqual({ userId: '10', username: 'alice', role: 'attendee', exp: futureExp })
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBe(access)
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBe(refresh)
  })

  it('logs in via POST /api/token/ and extracts JWT claims', async () => {
    const access = createTestJwt({ userId: '2', username: 'hostuser', role: 'host', exp: futureExp })
    const refresh = createTestJwt({ userId: '2', username: 'hostuser', role: 'host', exp: futureExp + 86400 })

    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ access, refresh }, 200))
    vi.stubGlobal('fetch', fetchMock)

    await useAuthStore.getState().login({ username: 'hostuser', password: 'secret' })

    expect(fetchMock).toHaveBeenCalledWith('/api/token/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'hostuser', password: 'secret' }),
    })

    const state = useAuthStore.getState()
    expect(state.isAuthenticated).toBe(true)
    expect(state.user).toEqual({ userId: '2', username: 'hostuser', role: 'host', exp: futureExp })
  })

  it('refreshes expired access tokens automatically during authorizedFetch', async () => {
    const expiredAccess = createTestJwt({ userId: '5', username: 'bob', role: 'attendee', exp: expiredExp })
    const oldRefresh = createTestJwt({ userId: '5', username: 'bob', role: 'attendee', exp: futureExp })
    const newAccess = createTestJwt({ userId: '5', username: 'bob', role: 'attendee', exp: futureExp })
    const rotatedRefresh = createTestJwt({ userId: '5', username: 'bob', role: 'attendee', exp: futureExp + 86400 })

    useAuthStore.getState().setTokens(expiredAccess, oldRefresh)

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ access: newAccess, refresh: rotatedRefresh }, 200))
      .mockResolvedValueOnce(jsonResponse({ ok: true }, 200))
    vi.stubGlobal('fetch', fetchMock)

    const res = await authorizedFetch('/api/protected/')
    expect(res.status).toBe(200)
    expect(fetchMock).toHaveBeenNthCalledWith(1, '/api/token/refresh/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh: oldRefresh }),
    })

    const secondCallHeaders = fetchMock.mock.calls[1][1].headers as Headers
    expect(secondCallHeaders.get('Authorization')).toBe(`Bearer ${newAccess}`)
    expect(useAuthStore.getState().accessToken).toBe(newAccess)
    expect(useAuthStore.getState().refreshToken).toBe(rotatedRefresh)
  })

  it('clears session and sets expired message when refresh fails', async () => {
    const expiredAccess = createTestJwt({ userId: '5', username: 'bob', role: 'attendee', exp: expiredExp })
    const validRefresh = createTestJwt({ userId: '5', username: 'bob', role: 'attendee', exp: futureExp })

    useAuthStore.getState().setTokens(expiredAccess, validRefresh)

    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ detail: 'Token is blacklisted' }, 401))
    vi.stubGlobal('fetch', fetchMock)

    const result = await useAuthStore.getState().refreshSession()
    expect(result).toBeNull()

    const state = useAuthStore.getState()
    expect(state.isAuthenticated).toBe(false)
    expect(state.accessToken).toBeNull()
    expect(state.refreshToken).toBeNull()
    expect(state.sessionMessage).toBe('Your session has expired. Please sign in again.')
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull()
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull()
  })

  it('logs out cleanly on the client without calling /api/auth/logout/', () => {
    const access = createTestJwt({ userId: '9', username: 'carol', role: 'attendee', exp: futureExp })
    const refresh = createTestJwt({ userId: '9', username: 'carol', role: 'attendee', exp: futureExp })
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    useAuthStore.getState().setTokens(access, refresh)
    useAuthStore.getState().logout()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(useAuthStore.getState().user).toBeNull()
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull()
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull()
  })

  it('calls POST /api/logout/ on logoutSession and deduplicates concurrent calls', async () => {
    const access = createTestJwt({ userId: '9', username: 'carol', role: 'attendee', exp: futureExp })
    const refresh = createTestJwt({ userId: '9', username: 'carol', role: 'attendee', exp: futureExp + 3600 })
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ detail: 'Successfully logged out.' }, 200))
    vi.stubGlobal('fetch', fetchMock)

    useAuthStore.getState().setTokens(access, refresh)
    await Promise.all([useAuthStore.getState().logoutSession(), useAuthStore.getState().logoutSession()])

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/api/logout/', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${access}`,
      },
      body: JSON.stringify({ refresh }),
    })
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull()
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull()
  })

  it('clears local tokens on logoutSession even when the backend request fails', async () => {
    const access = createTestJwt({ userId: '9', username: 'carol', role: 'attendee', exp: futureExp })
    const refresh = createTestJwt({ userId: '9', username: 'carol', role: 'attendee', exp: futureExp + 3600 })
    const fetchMock = vi.fn().mockRejectedValueOnce(new Error('Network offline'))
    vi.stubGlobal('fetch', fetchMock)

    useAuthStore.getState().setTokens(access, refresh)
    await useAuthStore.getState().logoutSession()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull()
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull()
  })

  it('clears local tokens on logoutSession when access token is expired without triggering refresh loop', async () => {
    const expiredAccess = createTestJwt({ userId: '9', username: 'carol', role: 'attendee', exp: expiredExp })
    const validRefresh = createTestJwt({ userId: '9', username: 'carol', role: 'attendee', exp: futureExp })
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    useAuthStore.getState().setTokens(expiredAccess, validRefresh)
    await useAuthStore.getState().logoutSession()

    expect(fetchMock).not.toHaveBeenCalled()
    expect(useAuthStore.getState().isAuthenticated).toBe(false)
    expect(localStorage.getItem(ACCESS_TOKEN_KEY)).toBeNull()
    expect(localStorage.getItem(REFRESH_TOKEN_KEY)).toBeNull()
  })
})
