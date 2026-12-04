import os

filepath = r'C:\Users\guntu\.cline\data\workspaces\chat\relay-monorepo\packages\signaling\index.js'

content = '''const express = require('express')
const { createServer } = require('http')
const { Server } = require('socket.io')
const jwt = require('jsonwebtoken')

const app = express()
const httpServer = createServer(app)

const io = new Server(httpServer, {
  cors: {
    origin: process.env.CLIENT_URL || 'http://localhost:5173',
    methods: ['GET', 'POST'],
  },
})

const JWT_SECRET = process.env.JWT_SECRET || 'signaling-secret'
const TURN_URL = process.env.TURN_URL
const TURN_USER = process.env.TURN_USER
const TURN_PASSWORD = process.env.TURN_PASSWORD

io.use((socket, next) => {
  const token = socket.handshake.auth.token
  if (!token) return next(new Error('Authentication error: no token'))
  try {
    const decoded = jwt.verify(token, JWT_SECRET)
    socket.userId = decoded.userId
    socket.username = decoded.username
    socket.role = decoded.role
    next()
  } catch (err) {
    next(new Error('Authentication error: invalid token'))
  }
})

io.on('connection', (socket) => {
  console.log(`User ${socket.username} (${socket.userId}) connected`)

  socket.on('disconnect', () => {
    console.log(`User ${socket.username} disconnected`)
  })

  socket.on('join-room', (roomId) => {
    socket.join(roomId)
    socket.to(roomId).emit('user-joined', { userId: socket.userId, username: socket.username })

    const turnInfo = {}
    if (TURN_URL) {
      turnInfo.urls = [TURN_URL]
      if (TURN_USER) turnInfo.credential = TURN_PASSWORD
      if (TURN_USER) turnInfo.username = TURN_USER
    }
    socket.emit('turn-config', turnInfo)

    const participants = []
    socket.to(roomId).clients((err, clients) => {
      if (err) return
      clients.forEach(id => {
        const clientSocket = io.sockets.sockets.get(id)
        if (clientSocket && clientSocket.username) {
          participants.push({ userId: clientSocket.userId, username: clientSocket.username })
        }
      })
      socket.emit('participants-list', participants)
    })
  })

  socket.on('leave-room', (roomId) => {
    socket.leave(roomId)
    socket.to(roomId).emit('user-left', { userId: socket.userId, username: socket.username })
  })

  socket.on('offer', (data) => {
    io.to(data.targetId).emit('offer', { sourceId: socket.userId, sdp: data.sdp })
  })

  socket.on('answer', (data) => {
    io.to(data.targetId).emit('answer', { sourceId: socket.userId, sdp: data.sdp })
  })

  socket.on('ice-candidate', (data) => {
    io.to(data.targetId).emit('ice-candidate', { sourceId: socket.userId, candidate: data.candidate })
  })
})

app.get('/health', (req, res) => {
  res.json({ status: 'ok', message: 'Signaling server is running' })
})

const PORT = parseInt(process.env.PORT, 10) || 3001

httpServer.listen(PORT, () => {
  console.log(`Signaling server listening on http://localhost:${PORT}`)
})

module.exports = { io, app }
'''

# Ensure directory exists
os.makedirs(os.path.dirname(filepath), exist_ok=True)

with open(filepath, 'w', encoding='utf-8') as f:
    f.write(content)

print('Signaling index.js written successfully')
