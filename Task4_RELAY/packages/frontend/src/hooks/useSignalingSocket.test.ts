import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useSignalingSocket } from './useSignalingSocket'
import { useAuthStore } from '../store/authStore'
import { createTestJwt } from '../test/jwtHelper'
import { FakeSocket } from '../test/webrtcMocks'

let latestFakeSocket: FakeSocket | null = null
const createAuthenticatedSocketMock = vi.fn((token: string) => {
  const sock = new FakeSocket()
  sock.auth = { token }
  latestFakeSocket = sock
  return sock
})

vi.mock('../lib/socket', () => ({
  createAuthenticatedSocket: (token: string) => createAuthenticatedSocketMock(token),
}))

describe('useSignalingSocket', () => {
  const futureExp = Math.floor(Date.now() / 1000) + 3600

  beforeEach(() => {
    latestFakeSocket = null
    createAuthenticatedSocketMock.mockClear()
    localStorage.clear()
    useAuthStore.getState().logout()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('creates an authenticated socket with JWT from authStore and joins room on connect', async () => {
    const access = createTestJwt({ userId: '1', username: 'alice', role: 'host', exp: futureExp })
    const refresh = createTestJwt({ userId: '1', username: 'alice', role: 'host', exp: futureExp + 3600 })
    useAuthStore.getState().setTokens(access, refresh)

    const { result, unmount } = renderHook(() => useSignalingSocket('room-abc'))

    await waitFor(() => {
      expect(result.current.socket).not.toBeNull()
    })

    expect(createAuthenticatedSocketMock).toHaveBeenCalledWith(access)
    expect(latestFakeSocket?.connectCalls).toBe(0)

    let detachJoin: (() => void) | undefined
    act(() => {
      detachJoin = result.current.connectAndJoin()
    })

    expect(latestFakeSocket?.connectCalls).toBe(1)
    expect(result.current.connectionStatus).toBe('connected')
    expect(latestFakeSocket?.emitted).toContainEqual({ event: 'join-room', args: ['room-abc'] })

    act(() => {
      detachJoin?.()
      result.current.leaveAndDisconnect()
    })

    expect(latestFakeSocket?.emitted).toContainEqual({ event: 'leave-room', args: ['room-abc'] })
    expect(latestFakeSocket?.disconnectCalls).toBeGreaterThanOrEqual(1)

    unmount()
  })

  it('refreshes JWT and reconnects on Authentication error connect_error', async () => {
    const access = createTestJwt({ userId: '2', username: 'bob', role: 'attendee', exp: futureExp })
    const refresh = createTestJwt({ userId: '2', username: 'bob', role: 'attendee', exp: futureExp + 3600 })
    const freshAccess = createTestJwt({ userId: '2', username: 'bob', role: 'attendee', exp: futureExp + 7200 })

    useAuthStore.getState().setTokens(access, refresh)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        new Response(JSON.stringify({ access: freshAccess, refresh }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    )

    const { result } = renderHook(() => useSignalingSocket('room-auth'))
    await waitFor(() => expect(result.current.socket).not.toBeNull())

    await act(async () => {
      latestFakeSocket?.trigger('connect_error', new Error('Authentication error: token expired'))
    })

    await waitFor(() => {
      expect(latestFakeSocket?.auth).toEqual({ token: freshAccess })
    })
    expect(latestFakeSocket?.connectCalls).toBeGreaterThanOrEqual(1)
  })

  it('reports error when no authenticated token is available', async () => {
    const { result } = renderHook(() => useSignalingSocket('room-noauth'))

    await waitFor(() => {
      expect(result.current.connectionStatus).toBe('error')
    })
    expect(result.current.connectionError).toMatch(/authentication required/i)
    expect(createAuthenticatedSocketMock).not.toHaveBeenCalled()
  })

  it('rejects invalid room IDs without creating a socket', async () => {
    const access = createTestJwt({ userId: '1', username: 'alice', role: 'host', exp: futureExp })
    const refresh = createTestJwt({ userId: '1', username: 'alice', role: 'host', exp: futureExp + 3600 })
    useAuthStore.getState().setTokens(access, refresh)

    const { result } = renderHook(() => useSignalingSocket('x'.repeat(129)))

    await waitFor(() => {
      expect(result.current.connectionStatus).toBe('error')
    })
    expect(result.current.connectionError).toMatch(/128 characters/i)
    expect(createAuthenticatedSocketMock).not.toHaveBeenCalled()
  })

  it('retries connection by reusing existing socket without creating duplicates', async () => {
    const access = createTestJwt({ userId: '1', username: 'alice', role: 'host', exp: futureExp })
    const refresh = createTestJwt({ userId: '1', username: 'alice', role: 'host', exp: futureExp + 3600 })
    useAuthStore.getState().setTokens(access, refresh)

    const { result } = renderHook(() => useSignalingSocket('room-retry'))
    await waitFor(() => expect(result.current.socket).not.toBeNull())

    let detachJoin: (() => void) | undefined
    act(() => {
      detachJoin = result.current.connectAndJoin()
    })
    expect(latestFakeSocket?.connectCalls).toBe(1)

    act(() => {
      latestFakeSocket!.connected = false
      latestFakeSocket?.trigger('connect_error', new Error('Network unreachable'))
    })

    expect(result.current.connectionStatus).toBe('error')
    expect(result.current.connectionError).toBe('Network unreachable')
    expect(createAuthenticatedSocketMock).toHaveBeenCalledTimes(1)

    await act(async () => {
      await result.current.retryConnection()
    })

    // Reused the existing socket rather than creating a duplicate
    expect(createAuthenticatedSocketMock).toHaveBeenCalledTimes(1)
    expect(latestFakeSocket?.connectCalls).toBe(2)
    expect(result.current.connectionStatus).toBe('connected')
    expect(result.current.connectionError).toBeNull()
    detachJoin?.()
  })

  it('transitions from reconnecting to error on Manager reconnect_failed and cleans up Manager listeners on unmount', async () => {
    const access = createTestJwt({ userId: '1', username: 'alice', role: 'host', exp: futureExp })
    const refresh = createTestJwt({ userId: '1', username: 'alice', role: 'host', exp: futureExp + 3600 })
    useAuthStore.getState().setTokens(access, refresh)

    const { result, unmount } = renderHook(() => useSignalingSocket('room-reconnect-failed'))
    await waitFor(() => expect(result.current.socket).not.toBeNull())

    const sock = latestFakeSocket!
    expect(sock.io.listeners.get('reconnect_attempt')?.size).toBe(1)
    expect(sock.io.listeners.get('reconnect_failed')?.size).toBe(1)

    act(() => {
      sock.trigger('disconnect', 'transport close')
    })
    expect(result.current.connectionStatus).toBe('reconnecting')

    act(() => {
      sock.io.trigger('reconnect_failed')
    })
    expect(result.current.connectionStatus).toBe('error')
    expect(result.current.connectionError).toBe('Unable to reconnect to signaling server. Please retry.')

    unmount()
    expect(sock.io.listeners.get('reconnect_attempt')?.size ?? 0).toBe(0)
    expect(sock.io.listeners.get('reconnect_failed')?.size ?? 0).toBe(0)
  })
})
