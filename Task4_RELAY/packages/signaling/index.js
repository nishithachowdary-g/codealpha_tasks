const fs = require('fs')
const path = require('path')
const { createServer } = require('http')
const express = require('express')
const { Server } = require('socket.io')
const jwt = require('jsonwebtoken')
const yjs = require('yjs')
const dotenv = require('dotenv')

const ROOT_ENV_PATH = path.resolve(__dirname, '../../.env')
if (fs.existsSync(ROOT_ENV_PATH)) {
  dotenv.config({ path: ROOT_ENV_PATH })
}

const DEFAULT_DEV_JWT_SECRET = 'signaling-secret'
const MAX_ROOM_ID_LENGTH = 128
const MAX_WHITEBOARD_OP_BYTES = 1024 * 1024
const DEFAULT_RATE_LIMIT_MAX = 20
const DEFAULT_RATE_LIMIT_WINDOW_MS = 1000

function extractRoomId(payload) {
  const raw = typeof payload === 'string' ? payload : payload && typeof payload === 'object' ? payload.roomId : null
  if (typeof raw !== 'string') return null
  const trimmed = raw.trim()
  if (!trimmed || trimmed.length > MAX_ROOM_ID_LENGTH) return null
  return trimmed
}

function normalizeId(value) {
  if (typeof value === 'string') {
    const trimmed = value.trim()
    return trimmed || null
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value)
  }
  return null
}

function extractToken(handshake, { allowQueryToken = true } = {}) {
  const queryToken = handshake?.query?.token
  if (!allowQueryToken && typeof queryToken === 'string' && queryToken.trim()) {
    return { token: null, error: 'Authentication error: query-string token not allowed in production' }
  }

  const authToken = handshake?.auth?.token
  if (typeof authToken === 'string' && authToken.trim()) {
    return { token: authToken.trim(), error: null }
  }

  if (allowQueryToken && typeof queryToken === 'string' && queryToken.trim()) {
    return { token: queryToken.trim(), error: null }
  }

  const authHeader = handshake?.headers?.authorization
  if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim()
    if (bearer) return { token: bearer, error: null }
  }

  return { token: null, error: 'Authentication error: no token' }
}

function toUint8Array(value) {
  if (Buffer.isBuffer(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  }
  if (value instanceof Uint8Array) {
    return value
  }
  if (value instanceof ArrayBuffer) {
    return new Uint8Array(value)
  }
  return null
}

function buildTurnConfig({ turnUrl, turnUser, turnPassword }) {
  if (!turnUrl) return {}
  const info = { urls: [turnUrl] }
  if (turnUser && turnPassword) {
    info.username = turnUser
    info.credential = turnPassword
  }
  return info
}

function resolveCorsOrigin(clientUrl) {
  if (!clientUrl || typeof clientUrl !== 'string') {
    return 'http://localhost:5173'
  }
  const origins = clientUrl
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean)
  if (origins.length <= 1) {
    return origins[0] || 'http://localhost:5173'
  }
  return origins
}

function createSignalingServer(options = {}) {
  const isProd = (options.nodeEnv ?? process.env.NODE_ENV) === 'production'
  const jwtSecret = options.jwtSecret ?? process.env.JWT_SECRET ?? (isProd ? '' : DEFAULT_DEV_JWT_SECRET)

  if (
    isProd &&
    (typeof jwtSecret !== 'string' ||
      jwtSecret.length < 32 ||
      jwtSecret.startsWith('change-me') ||
      jwtSecret === DEFAULT_DEV_JWT_SECRET)
  ) {
    throw new Error(
      'JWT_SECRET must be at least 32 characters and not a default placeholder when NODE_ENV is production.',
    )
  }

  const clientUrl = options.clientUrl ?? process.env.CLIENT_URL ?? 'http://localhost:5173'
  const turnUrl = options.turnUrl ?? process.env.TURN_URL
  const turnUser = options.turnUser ?? process.env.TURN_USER
  const turnPassword = options.turnPassword ?? process.env.TURN_PASSWORD
  const maxRoomParticipants =
    options.maxRoomParticipants ?? (parseInt(process.env.MAX_ROOM_PARTICIPANTS, 10) || 8)
  const rateLimitMax =
    options.rateLimitMax ?? (parseInt(process.env.RATE_LIMIT_MAX, 10) || DEFAULT_RATE_LIMIT_MAX)
  const rateLimitWindowMs =
    options.rateLimitWindowMs ??
    (parseInt(process.env.RATE_LIMIT_WINDOW_MS, 10) || DEFAULT_RATE_LIMIT_WINDOW_MS)

  const app = express()
  const httpServer = createServer(app)
  const io = new Server(httpServer, {
    cors: {
      origin: resolveCorsOrigin(clientUrl),
      methods: ['GET', 'POST'],
    },
  })

  const roomDocs = new Map()
  const clientRateLimits = new Map()

  function consumeRateLimit(socketId, now = Date.now()) {
    let timestamps = clientRateLimits.get(socketId)
    if (!timestamps) {
      timestamps = []
      clientRateLimits.set(socketId, timestamps)
    }

    const cutoff = now - rateLimitWindowMs
    while (timestamps.length > 0 && timestamps[0] <= cutoff) {
      timestamps.shift()
    }

    if (timestamps.length >= rateLimitMax) {
      return false
    }

    timestamps.push(now)
    return true
  }

  app.get('/health', (_req, res) => {
    res.json({ status: 'ok', message: 'Signaling server is running' })
  })

  io.use((socket, next) => {
    const { token, error } = extractToken(socket.handshake, { allowQueryToken: !isProd })
    if (!token) {
      return next(new Error(error || 'Authentication error: no token'))
    }

    try {
      const decoded = jwt.verify(token, jwtSecret, { algorithms: ['HS256'] })
      if (!decoded || typeof decoded !== 'object') {
        return next(new Error('Authentication error: invalid token'))
      }

      const userId = normalizeId(decoded.userId)
      const username = typeof decoded.username === 'string' ? decoded.username.trim() : ''
      const role = typeof decoded.role === 'string' ? decoded.role.trim() : ''

      if (!userId || !username || !role) {
        return next(new Error('Authentication error: invalid token claims'))
      }

      socket.userId = userId
      socket.username = username
      socket.role = role
      socket.data.joinedRooms = new Set()
      return next()
    } catch (err) {
      if (err && err.name === 'TokenExpiredError') {
        return next(new Error('Authentication error: token expired'))
      }
      return next(new Error('Authentication error: invalid token'))
    }
  })

  async function leaveRoomForSocket(socket, roomId) {
    if (!socket.data.joinedRooms.has(roomId)) {
      return
    }

    socket.data.joinedRooms.delete(roomId)
    await socket.leave(roomId)

    const remainingSockets = await io.in(roomId).fetchSockets()
    if (remainingSockets.length === 0) {
      const roomDoc = roomDocs.get(roomId)
      if (roomDoc) {
        roomDoc.destroy()
        roomDocs.delete(roomId)
      }
      return
    }

    const userStillPresent = remainingSockets.some((s) => s.userId === socket.userId)
    if (!userStillPresent) {
      io.to(roomId).emit('user-left', {
        userId: socket.userId,
        username: socket.username,
      })
    }
  }

  async function relayDirectSignaling(socket, eventName, data, validatePayload) {
    if (!data || typeof data !== 'object') {
      socket.emit('signaling-error', { event: eventName, message: 'Invalid signaling payload' })
      return
    }

    const targetId = normalizeId(data.targetId)
    if (!targetId || targetId === socket.userId) {
      socket.emit('signaling-error', { event: eventName, message: 'Invalid target participant' })
      return
    }

    const payloadValidationError = validatePayload(data)
    if (payloadValidationError) {
      socket.emit('signaling-error', { event: eventName, message: payloadValidationError })
      return
    }

    if (socket.data.joinedRooms.size === 0) {
      socket.emit('signaling-error', {
        event: eventName,
        message: 'Unauthorized: join a room before signaling',
      })
      return
    }

    let candidateRooms
    if (data.roomId !== undefined) {
      const requestedRoom = extractRoomId(data.roomId)
      if (!requestedRoom || !socket.data.joinedRooms.has(requestedRoom)) {
        socket.emit('signaling-error', {
          event: eventName,
          message: 'Unauthorized: sender is not in the specified room',
        })
        return
      }
      candidateRooms = [requestedRoom]
    } else {
      candidateRooms = Array.from(socket.data.joinedRooms)
    }

    const targetSocketIds = new Set()
    for (const roomId of candidateRooms) {
      const roomSockets = await io.in(roomId).fetchSockets()
      for (const peerSocket of roomSockets) {
        if (peerSocket.id !== socket.id && peerSocket.userId === targetId) {
          targetSocketIds.add(peerSocket.id)
        }
      }
    }

    if (targetSocketIds.size === 0) {
      socket.emit('signaling-error', {
        event: eventName,
        message: 'Target participant is not in the room',
      })
      return
    }

    const outboundPayload =
      eventName === 'ice-candidate'
        ? { sourceId: socket.userId, candidate: data.candidate, ...(data.roomId ? { roomId: data.roomId } : {}) }
        : { sourceId: socket.userId, sdp: data.sdp, ...(data.roomId ? { roomId: data.roomId } : {}) }

    for (const targetSocketId of targetSocketIds) {
      io.to(targetSocketId).emit(eventName, outboundPayload)
    }
  }

  io.on('connection', (socket) => {
    console.log(`User ${socket.username} (${socket.userId}) connected`)

    socket.use((packet, next) => {
      const eventName = Array.isArray(packet) && typeof packet[0] === 'string' ? packet[0] : 'unknown'
      if (eventName === 'disconnect' || eventName === 'disconnecting') {
        return next()
      }

      if (!consumeRateLimit(socket.id)) {
        socket.emit('signaling-error', {
          event: eventName,
          message: `Rate limit exceeded: maximum ${rateLimitMax} messages per second`,
        })
        return
      }

      return next()
    })

    socket.on('disconnecting', () => {
      const rooms = Array.from(socket.data.joinedRooms)
      for (const roomId of rooms) {
        void leaveRoomForSocket(socket, roomId).catch((err) => {
          console.error('Room cleanup error during disconnect:', err?.message || err)
        })
      }
    })

    socket.on('disconnect', () => {
      clientRateLimits.delete(socket.id)
      console.log(`User ${socket.username} disconnected`)
    })

    socket.on('join-room', async (payload) => {
      const roomId = extractRoomId(payload)
      if (!roomId) {
        socket.emit('signaling-error', { event: 'join-room', message: 'Invalid room ID' })
        return
      }

      const existingSockets = await io.in(roomId).fetchSockets()
      const distinctUsers = new Set(existingSockets.map((s) => s.userId))
      const alreadyInRoom = socket.data.joinedRooms.has(roomId)

      if (!distinctUsers.has(socket.userId) && distinctUsers.size >= maxRoomParticipants) {
        socket.emit('signaling-error', {
          event: 'join-room',
          roomId,
          message: 'Room is at maximum capacity',
        })
        return
      }

      const userAlreadyPresentInRoom = existingSockets.some(
        (s) => s.id !== socket.id && s.userId === socket.userId,
      )

      await socket.join(roomId)
      socket.data.joinedRooms.add(roomId)

      let roomDoc = roomDocs.get(roomId)
      if (!roomDoc) {
        roomDoc = new yjs.Doc()
        roomDocs.set(roomId, roomDoc)
      }

      const update = yjs.encodeStateAsUpdate(roomDoc)
      socket.emit('whiteboard-state', { roomId, update })
      socket.emit('turn-config', buildTurnConfig({ turnUrl, turnUser, turnPassword }))

      const updatedSockets = await io.in(roomId).fetchSockets()
      const seenPeers = new Set()
      const participants = []

      for (const clientSocket of updatedSockets) {
        if (clientSocket.id === socket.id) continue
        if (clientSocket.userId === socket.userId) continue
        if (seenPeers.has(clientSocket.userId)) continue
        seenPeers.add(clientSocket.userId)
        participants.push({
          userId: clientSocket.userId,
          username: clientSocket.username,
          role: clientSocket.role,
        })
      }

      socket.emit('participants-list', participants)

      if (!alreadyInRoom && !userAlreadyPresentInRoom) {
        socket.to(roomId).emit('user-joined', {
          userId: socket.userId,
          username: socket.username,
          role: socket.role,
        })
      }
    })

    socket.on('leave-room', async (payload) => {
      const roomId = extractRoomId(payload)
      if (!roomId) {
        socket.emit('signaling-error', { event: 'leave-room', message: 'Invalid room ID' })
        return
      }
      await leaveRoomForSocket(socket, roomId)
    })

    socket.on('offer', async (data) => {
      await relayDirectSignaling(socket, 'offer', data, (payload) => {
        if (!payload.sdp || (typeof payload.sdp !== 'string' && typeof payload.sdp !== 'object')) {
          return 'Invalid SDP offer'
        }
        return null
      })
    })

    socket.on('answer', async (data) => {
      await relayDirectSignaling(socket, 'answer', data, (payload) => {
        if (!payload.sdp || (typeof payload.sdp !== 'string' && typeof payload.sdp !== 'object')) {
          return 'Invalid SDP answer'
        }
        return null
      })
    })

    socket.on('ice-candidate', async (data) => {
      await relayDirectSignaling(socket, 'ice-candidate', data, (payload) => {
        if (!payload.candidate || typeof payload.candidate !== 'object') {
          return 'Invalid ICE candidate'
        }
        return null
      })
    })

    socket.on('whiteboard-op', (data) => {
      if (!data || typeof data !== 'object') {
        socket.emit('signaling-error', { event: 'whiteboard-op', message: 'Invalid whiteboard payload' })
        return
      }

      const roomId = extractRoomId(data.roomId)
      if (!roomId || !socket.data.joinedRooms.has(roomId)) {
        socket.emit('signaling-error', {
          event: 'whiteboard-op',
          message: 'Unauthorized: join the room before updating the whiteboard',
        })
        return
      }

      const roomDoc = roomDocs.get(roomId)
      if (!roomDoc) {
        socket.emit('signaling-error', { event: 'whiteboard-op', message: 'Unknown room' })
        return
      }

      const updateBytes = toUint8Array(data.op)
      if (!updateBytes || updateBytes.byteLength === 0 || updateBytes.byteLength > MAX_WHITEBOARD_OP_BYTES) {
        socket.emit('signaling-error', { event: 'whiteboard-op', message: 'Invalid whiteboard update' })
        return
      }

      try {
        yjs.applyUpdate(roomDoc, updateBytes)
      } catch {
        socket.emit('signaling-error', { event: 'whiteboard-op', message: 'Malformed Yjs update' })
        return
      }

      socket.to(roomId).emit('whiteboard-op', { roomId, op: updateBytes })
    })
  })

  return { app, httpServer, io, roomDocs, clientRateLimits }
}

if (require.main === module) {
  const { httpServer } = createSignalingServer()
  const PORT = parseInt(process.env.PORT, 10) || 3001
  httpServer.listen(PORT, () => {
    console.log(`Signaling server listening on http://localhost:${PORT}`)
  })
}

module.exports = { createSignalingServer }
