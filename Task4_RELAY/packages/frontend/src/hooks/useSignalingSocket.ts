import { useCallback, useEffect, useRef, useState } from 'react'
import { createAuthenticatedSocket, type SignalingSocket } from '../lib/socket'
import { useAuthStore } from '../store/authStore'

export type ConnectionStatus = 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'error'

export const MAX_ROOM_ID_LENGTH = 128

export function validateRoomId(raw: string | undefined): { valid: true; roomId: string } | { valid: false; error: string } {
  if (typeof raw !== 'string') {
    return { valid: false, error: 'Please enter a room ID.' }
  }
  const trimmed = raw.trim()
  if (!trimmed) {
    return { valid: false, error: 'Please enter a room ID.' }
  }
  if (trimmed.length > MAX_ROOM_ID_LENGTH) {
    return { valid: false, error: `Room ID must be ${MAX_ROOM_ID_LENGTH} characters or fewer.` }
  }
  return { valid: true, roomId: trimmed }
}

export interface UseSignalingSocketResult {
  socket: SignalingSocket | null
  connectionStatus: ConnectionStatus
  connectionError: string | null
  connectAndJoin: () => () => void
  retryConnection: () => Promise<void>
  leaveAndDisconnect: () => void
}

export function useSignalingSocket(roomId: string): UseSignalingSocketResult {
  const [socket, setSocket] = useState<SignalingSocket | null>(null)
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>('connecting')
  const [connectionError, setConnectionError] = useState<string | null>(null)

  const ensureValidAccessToken = useAuthStore((state) => state.ensureValidAccessToken)
  const refreshSession = useAuthStore((state) => state.refreshSession)
  const socketRef = useRef<SignalingSocket | null>(null)
  const joinedRef = useRef(false)
  const retryingRef = useRef(false)
  const [retryNonce, setRetryNonce] = useState(0)

  useEffect(() => {
    let disposed = false
    let activeSocket: SignalingSocket | null = null
    let detachManagerListeners: (() => void) | null = null

    const validation = validateRoomId(roomId)
    if (!validation.valid) {
      setConnectionStatus('error')
      setConnectionError(validation.error)
      setSocket(null)
      socketRef.current = null
      joinedRef.current = false
      return () => {}
    }

    setConnectionStatus('connecting')
    setConnectionError(null)
    joinedRef.current = false

    async function initSocket() {
      const token = await ensureValidAccessToken()
      if (disposed) return

      if (!token) {
        setConnectionStatus('error')
        setConnectionError('Authentication required. Please sign in again.')
        return
      }

      activeSocket = createAuthenticatedSocket(token)
      socketRef.current = activeSocket

      const handleDisconnect = (reason: string) => {
        if (disposed) return
        joinedRef.current = false
        if (reason === 'io client disconnect') {
          setConnectionStatus('disconnected')
        } else {
          setConnectionStatus('reconnecting')
        }
      }

      const handleReconnectAttempt = async () => {
        if (disposed || !activeSocket) return
        setConnectionStatus('reconnecting')
        const freshToken = await ensureValidAccessToken()
        if (freshToken && activeSocket) {
          activeSocket.auth = { token: freshToken }
        }
      }

      const handleReconnectFailed = () => {
        if (disposed) return
        setConnectionStatus('error')
        setConnectionError('Unable to reconnect to signaling server. Please retry.')
      }

      const handleConnectError = async (err: Error) => {
        if (disposed) return
        const msg = err?.message || 'Unable to connect to signaling server.'
        if (msg.toLowerCase().includes('authentication error')) {
          const refreshed = await refreshSession()
          if (refreshed && activeSocket && !disposed) {
            activeSocket.auth = { token: refreshed }
            setConnectionStatus('reconnecting')
            activeSocket.connect()
            return
          }
          setConnectionStatus('error')
          setConnectionError('Session authentication failed. Please sign in again.')
          activeSocket?.disconnect()
          return
        }
        setConnectionStatus('error')
        setConnectionError(msg)
      }

      const handleSignalingError = (payload: { message?: string }) => {
        if (disposed) return
        if (payload?.message) {
          setConnectionError(payload.message)
        }
      }

      activeSocket.on('disconnect', handleDisconnect)
      activeSocket.on('connect_error', handleConnectError)
      activeSocket.on('signaling-error', handleSignalingError)
      activeSocket.io.on('reconnect_attempt', handleReconnectAttempt)
      activeSocket.io.on('reconnect_failed', handleReconnectFailed)
      detachManagerListeners = () => {
        activeSocket?.io.off('reconnect_attempt', handleReconnectAttempt)
        activeSocket?.io.off('reconnect_failed', handleReconnectFailed)
      }

      setSocket(activeSocket)
    }

    void initSocket()

    return () => {
      disposed = true
      detachManagerListeners?.()
      if (activeSocket) {
        if (joinedRef.current && activeSocket.connected) {
          activeSocket.emit('leave-room', roomId)
        }
        activeSocket.removeAllListeners()
        activeSocket.disconnect()
      }
      socketRef.current = null
      joinedRef.current = false
      setSocket(null)
    }
  }, [roomId, retryNonce, ensureValidAccessToken, refreshSession])

  const connectAndJoin = useCallback(() => {
    const active = socketRef.current
    if (!active) return () => {}

    const handleConnectAndJoin = () => {
      setConnectionStatus('connected')
      setConnectionError(null)
      joinedRef.current = true
      active.emit('join-room', roomId)
    }

    active.on('connect', handleConnectAndJoin)
    if (active.connected) {
      handleConnectAndJoin()
    } else {
      active.connect()
    }

    return () => {
      active.off('connect', handleConnectAndJoin)
    }
  }, [roomId])

  const retryConnection = useCallback(async () => {
    if (retryingRef.current) return

    const validation = validateRoomId(roomId)
    if (!validation.valid) {
      setConnectionStatus('error')
      setConnectionError(validation.error)
      return
    }

    retryingRef.current = true
    setConnectionStatus('reconnecting')
    setConnectionError(null)

    try {
      const active = socketRef.current
      if (!active) {
        setRetryNonce((n) => n + 1)
        return
      }

      if (active.connected) {
        setConnectionStatus('connected')
        return
      }

      const token = (await ensureValidAccessToken()) ?? (await refreshSession())
      if (!token) {
        setConnectionStatus('error')
        setConnectionError('Session authentication failed. Please sign in again.')
        return
      }

      active.auth = { token }
      active.connect()
    } finally {
      retryingRef.current = false
    }
  }, [roomId, ensureValidAccessToken, refreshSession])

  const leaveAndDisconnect = useCallback(() => {
    const active = socketRef.current
    if (active) {
      if (joinedRef.current && active.connected) {
        active.emit('leave-room', roomId)
      }
      joinedRef.current = false
      active.disconnect()
    }
    setConnectionStatus('disconnected')
  }, [roomId])

  return {
    socket,
    connectionStatus,
    connectionError,
    connectAndJoin,
    retryConnection,
    leaveAndDisconnect,
  }
}
