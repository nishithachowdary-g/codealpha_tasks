import { io, type Socket } from 'socket.io-client'

export type SignalingSocket = Socket

export function getSignalingUrl(): string | undefined {
  const configured = import.meta.env?.VITE_SIGNALING_URL
  if (typeof configured === 'string' && configured.trim()) {
    return configured.trim()
  }
  return undefined
}

export function createAuthenticatedSocket(token: string): SignalingSocket {
  const url = getSignalingUrl()
  const options = {
    autoConnect: false,
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: 5,
    reconnectionDelay: 1000,
  }

  return url ? io(url, options) : io(options)
}
