const { describe, it, beforeEach, afterEach } = require('node:test')
const assert = require('node:assert/strict')
const jwt = require('jsonwebtoken')
const yjs = require('yjs')
const { io: createClient } = require('socket.io-client')
const { createSignalingServer } = require('./index')

const TEST_JWT_SECRET = 'test-shared-jwt-secret-at-least-32-bytes'

function signToken(claims, secret = TEST_JWT_SECRET, options = {}) {
  return jwt.sign(claims, secret, { algorithm: 'HS256', expiresIn: '15m', ...options })
}

function onceEvent(emitter, event, timeoutMs = 2000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      emitter.off(event, onEvent)
      reject(new Error(`Timed out waiting for event "${event}"`))
    }, timeoutMs)

    function onEvent(payload) {
      clearTimeout(timer)
      resolve(payload)
    }

    emitter.once(event, onEvent)
  })
}

function connectClient(baseUrl, options = {}) {
  const client = createClient(baseUrl, {
    transports: ['websocket'],
    forceNew: true,
    reconnection: false,
    ...options,
  })

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      client.disconnect()
      reject(new Error('Timed out connecting client'))
    }, 2000)

    client.once('connect', () => {
      clearTimeout(timer)
      resolve(client)
    })

    client.once('connect_error', (err) => {
      clearTimeout(timer)
      client.disconnect()
      reject(err)
    })
  })
}

async function expectNoEvent(emitter, event, waitMs = 150) {
  let received = false
  const handler = () => {
    received = true
  }
  emitter.on(event, handler)
  await new Promise((r) => setTimeout(r, waitMs))
  emitter.off(event, handler)
  assert.equal(received, false, `Expected not to receive "${event}"`)
}

describe('RELAY Socket.IO Signaling Server', () => {
  let serverCtx
  let baseUrl
  const clientsToClose = []

  async function startTestServer(overrides = {}) {
    serverCtx = createSignalingServer({
      jwtSecret: TEST_JWT_SECRET,
      clientUrl: 'http://localhost:5173',
      turnUrl: 'turn:turn.example.com:3478',
      turnUser: 'relay-user',
      turnPassword: 'relay-password',
      ...overrides,
    })

    await new Promise((resolve) => {
      serverCtx.httpServer.listen(0, '127.0.0.1', resolve)
    })
    const { port } = serverCtx.httpServer.address()
    baseUrl = `http://127.0.0.1:${port}`
  }

  async function trackClient(options) {
    const client = await connectClient(baseUrl, options)
    clientsToClose.push(client)
    return client
  }

  beforeEach(async () => {
    await startTestServer()
  })

  afterEach(async () => {
    while (clientsToClose.length > 0) {
      const c = clientsToClose.pop()
      if (c.connected) c.disconnect()
    }
    if (serverCtx) {
      await new Promise((resolve) => serverCtx.io.close(resolve))
      serverCtx = null
    }
  })

  it('starts and serves GET /health', async () => {
    const res = await fetch(`${baseUrl}/health`)
    assert.equal(res.status, 200)
    const body = await res.json()
    assert.deepEqual(body, { status: 'ok', message: 'Signaling server is running' })
  })

  it('accepts valid JWT via auth.token and query.token matching Django claims', async () => {
    const token1 = signToken({ userId: '1', username: 'alice', role: 'host' })
    const token2 = signToken({ userId: '2', username: 'bob', role: 'attendee' })

    const c1 = await trackClient({ auth: { token: token1 } })
    const c2 = await trackClient({ query: { token: token2 } })

    assert.equal(c1.connected, true)
    assert.equal(c2.connected, true)
  })

  it('rejects missing, invalid, expired, or incomplete JWTs', async () => {
    await assert.rejects(
      () => connectClient(baseUrl, {}),
      /Authentication error: no token/,
    )

    const wrongSecretToken = signToken(
      { userId: '1', username: 'alice', role: 'attendee' },
      'wrong-secret',
    )
    await assert.rejects(
      () => connectClient(baseUrl, { auth: { token: wrongSecretToken } }),
      /Authentication error: invalid token/,
    )

    const expiredToken = signToken(
      { userId: '1', username: 'alice', role: 'attendee' },
      TEST_JWT_SECRET,
      { expiresIn: -10 },
    )
    await assert.rejects(
      () => connectClient(baseUrl, { auth: { token: expiredToken } }),
      /Authentication error: token expired/,
    )

    const missingClaimsToken = signToken({ userId: '1', username: 'alice' })
    await assert.rejects(
      () => connectClient(baseUrl, { auth: { token: missingClaimsToken } }),
      /Authentication error: invalid token claims/,
    )
  })

  it('refuses to start in production without a strong JWT_SECRET (>= 32 chars)', () => {
    assert.throws(
      () => createSignalingServer({ nodeEnv: 'production', jwtSecret: '' }),
      /JWT_SECRET must be at least 32 characters/,
    )
    assert.throws(
      () => createSignalingServer({ nodeEnv: 'production', jwtSecret: 'signaling-secret' }),
      /JWT_SECRET must be at least 32 characters/,
    )
    assert.throws(
      () => createSignalingServer({ nodeEnv: 'production', jwtSecret: 'change-me-jwt-secret' }),
      /JWT_SECRET must be at least 32 characters/,
    )
    assert.throws(
      () => createSignalingServer({ nodeEnv: 'production', jwtSecret: 'short-key-under-32-bytes' }),
      /JWT_SECRET must be at least 32 characters/,
    )
  })

  it('rejects query-string JWT in production while accepting auth.token', async () => {
    await new Promise((resolve) => serverCtx.io.close(resolve))
    await startTestServer({ nodeEnv: 'production', jwtSecret: TEST_JWT_SECRET })

    const token = signToken({ userId: '1', username: 'alice', role: 'host' })

    await assert.rejects(
      () => connectClient(baseUrl, { query: { token } }),
      /Authentication error: query-string token not allowed in production/,
    )

    const validClient = await trackClient({ auth: { token } })
    assert.equal(validClient.connected, true)
  })

  it('supports room join, whiteboard-state, turn-config, participant discovery, and idempotency', async () => {
    const alice = await trackClient({
      auth: { token: signToken({ userId: '1', username: 'alice', role: 'host' }) },
    })
    const bob = await trackClient({
      auth: { token: signToken({ userId: '2', username: 'bob', role: 'attendee' }) },
    })

    const aliceStateP = onceEvent(alice, 'whiteboard-state')
    const aliceTurnP = onceEvent(alice, 'turn-config')
    const alicePeersP = onceEvent(alice, 'participants-list')

    alice.emit('join-room', 'room-alpha')

    const [aliceState, aliceTurn, alicePeers] = await Promise.all([
      aliceStateP,
      aliceTurnP,
      alicePeersP,
    ])
    assert.equal(aliceState.roomId, 'room-alpha')
    assert.ok(aliceState.update)
    assert.deepEqual(aliceTurn, {
      urls: ['turn:turn.example.com:3478'],
      username: 'relay-user',
      credential: 'relay-password',
    })
    assert.deepEqual(alicePeers, [])
    assert.equal(serverCtx.roomDocs.has('room-alpha'), true)

    const aliceSeesBobP = onceEvent(alice, 'user-joined')
    const bobPeersP = onceEvent(bob, 'participants-list')
    bob.emit('join-room', 'room-alpha')

    const [aliceSeesBob, bobPeers] = await Promise.all([aliceSeesBobP, bobPeersP])
    assert.deepEqual(aliceSeesBob, { userId: '2', username: 'bob', role: 'attendee' })
    assert.deepEqual(bobPeers, [{ userId: '1', username: 'alice', role: 'host' }])

    // Re-joining the same room from the same socket must not re-broadcast user-joined
    const bobPeersAgainP = onceEvent(bob, 'participants-list')
    bob.emit('join-room', 'room-alpha')
    await bobPeersAgainP
    await expectNoEvent(alice, 'user-joined', 100)
  })

  it('routes offer, answer, and ice-candidate only to the targeted participant in the same room', async () => {
    const alice = await trackClient({
      auth: { token: signToken({ userId: '1', username: 'alice', role: 'host' }) },
    })
    const bob = await trackClient({
      auth: { token: signToken({ userId: '2', username: 'bob', role: 'attendee' }) },
    })
    const carol = await trackClient({
      auth: { token: signToken({ userId: '3', username: 'carol', role: 'attendee' }) },
    })

    alice.emit('join-room', 'room-1')
    await onceEvent(alice, 'participants-list')
    bob.emit('join-room', 'room-1')
    await onceEvent(bob, 'participants-list')
    carol.emit('join-room', 'room-1')
    await onceEvent(carol, 'participants-list')

    const bobOfferP = onceEvent(bob, 'offer')
    alice.emit('offer', { targetId: '2', sdp: { type: 'offer', sdp: 'v=0-offer' } })
    const receivedOffer = await bobOfferP
    assert.deepEqual(receivedOffer, {
      sourceId: '1',
      sdp: { type: 'offer', sdp: 'v=0-offer' },
    })
    await expectNoEvent(carol, 'offer', 100)

    const aliceAnswerP = onceEvent(alice, 'answer')
    bob.emit('answer', { targetId: '1', sdp: { type: 'answer', sdp: 'v=0-answer' } })
    const receivedAnswer = await aliceAnswerP
    assert.deepEqual(receivedAnswer, {
      sourceId: '2',
      sdp: { type: 'answer', sdp: 'v=0-answer' },
    })
    await expectNoEvent(carol, 'answer', 100)

    const bobIceP = onceEvent(bob, 'ice-candidate')
    alice.emit('ice-candidate', {
      targetId: '2',
      candidate: { candidate: 'candidate:1 1 udp 1 127.0.0.1 9999 typ host' },
    })
    const receivedIce = await bobIceP
    assert.deepEqual(receivedIce, {
      sourceId: '1',
      candidate: { candidate: 'candidate:1 1 udp 1 127.0.0.1 9999 typ host' },
    })
    await expectNoEvent(carol, 'ice-candidate', 100)
  })

  it('notifies remaining participants on leave and disconnect, and cleans up empty rooms', async () => {
    const alice = await trackClient({
      auth: { token: signToken({ userId: '1', username: 'alice', role: 'host' }) },
    })
    const bob = await trackClient({
      auth: { token: signToken({ userId: '2', username: 'bob', role: 'attendee' }) },
    })

    alice.emit('join-room', 'room-cleanup')
    await onceEvent(alice, 'participants-list')
    bob.emit('join-room', 'room-cleanup')
    await onceEvent(bob, 'participants-list')
    assert.equal(serverCtx.roomDocs.has('room-cleanup'), true)

    // Abrupt disconnect by Bob notifies Alice
    const userLeftP = onceEvent(alice, 'user-left')
    bob.disconnect()
    const leftEvent = await userLeftP
    assert.deepEqual(leftEvent, { userId: '2', username: 'bob' })
    assert.equal(serverCtx.roomDocs.has('room-cleanup'), true)

    // Alice leaves; room becomes empty and Y.Doc is removed
    alice.emit('leave-room', 'room-cleanup')
    await new Promise((r) => setTimeout(r, 100))
    assert.equal(serverCtx.roomDocs.has('room-cleanup'), false)
  })

  it('rejects unauthorized signaling and cross-room routing attempts', async () => {
    const alice = await trackClient({
      auth: { token: signToken({ userId: '1', username: 'alice', role: 'host' }) },
    })
    const bob = await trackClient({
      auth: { token: signToken({ userId: '2', username: 'bob', role: 'attendee' }) },
    })
    const outsider = await trackClient({
      auth: { token: signToken({ userId: '99', username: 'outsider', role: 'attendee' }) },
    })

    alice.emit('join-room', 'room-a')
    await onceEvent(alice, 'participants-list')
    bob.emit('join-room', 'room-b')
    await onceEvent(bob, 'participants-list')

    // Outsider in no room cannot signal
    const outsiderErrP = onceEvent(outsider, 'signaling-error')
    outsider.emit('offer', { targetId: '1', sdp: { type: 'offer', sdp: 'bad' } })
    const outsiderErr = await outsiderErrP
    assert.match(outsiderErr.message, /Unauthorized/)

    // Alice in room-a cannot signal Bob in room-b
    const crossRoomErrP = onceEvent(alice, 'signaling-error')
    alice.emit('offer', { targetId: '2', sdp: { type: 'offer', sdp: 'bad' } })
    const crossRoomErr = await crossRoomErrP
    assert.match(crossRoomErr.message, /not in the room/i)
    await expectNoEvent(bob, 'offer', 100)

    // Outsider cannot send whiteboard-op to room-a
    const wbErrP = onceEvent(outsider, 'signaling-error')
    const doc = new yjs.Doc()
    doc.getArray('strokes').push([{ id: '1' }])
    outsider.emit('whiteboard-op', { roomId: 'room-a', op: yjs.encodeStateAsUpdate(doc) })
    const wbErr = await wbErrP
    assert.match(wbErr.message, /Unauthorized/)
  })

  it('handles malformed payloads safely without crashing', async () => {
    const alice = await trackClient({
      auth: { token: signToken({ userId: '1', username: 'alice', role: 'host' }) },
    })

    const err1P = onceEvent(alice, 'signaling-error')
    alice.emit('join-room', '   ')
    assert.equal((await err1P).event, 'join-room')

    alice.emit('join-room', 'room-safe')
    await onceEvent(alice, 'participants-list')

    const err2P = onceEvent(alice, 'signaling-error')
    alice.emit('offer', { targetId: '1', sdp: null })
    assert.equal((await err2P).event, 'offer')

    const err3P = onceEvent(alice, 'signaling-error')
    alice.emit('ice-candidate', null)
    assert.equal((await err3P).event, 'ice-candidate')

    const err4P = onceEvent(alice, 'signaling-error')
    alice.emit('whiteboard-op', { roomId: 'room-safe', op: 'not-binary' })
    assert.equal((await err4P).event, 'whiteboard-op')

    // Server remains healthy after malformed inputs
    const res = await fetch(`${baseUrl}/health`)
    assert.equal(res.status, 200)
  })

  it('relays valid Yjs whiteboard-op updates and syncs state to late joiners', async () => {
    const alice = await trackClient({
      auth: { token: signToken({ userId: '1', username: 'alice', role: 'host' }) },
    })
    const bob = await trackClient({
      auth: { token: signToken({ userId: '2', username: 'bob', role: 'attendee' }) },
    })

    alice.emit('join-room', 'room-yjs')
    await onceEvent(alice, 'participants-list')

    const aliceDoc = new yjs.Doc()
    aliceDoc.getArray('strokes').push([{ colour: '#a3e635', size: 3, points: [{ x: 1, y: 2 }] }])
    const op = yjs.encodeStateAsUpdate(aliceDoc)

    alice.emit('whiteboard-op', { roomId: 'room-yjs', op })
    await new Promise((r) => setTimeout(r, 80))

    const bobStateP = onceEvent(bob, 'whiteboard-state')
    bob.emit('join-room', 'room-yjs')
    const bobState = await bobStateP

    const bobDoc = new yjs.Doc()
    yjs.applyUpdate(bobDoc, new Uint8Array(bobState.update))
    assert.equal(bobDoc.getArray('strokes').length, 1)
  })

  it('enforces room capacity limit and emits signaling-error when full', async () => {
    await new Promise((resolve) => serverCtx.io.close(resolve))
    await startTestServer({ maxRoomParticipants: 2 })

    const c1 = await trackClient({
      auth: { token: signToken({ userId: '1', username: 'u1', role: 'host' }) },
    })
    const c2 = await trackClient({
      auth: { token: signToken({ userId: '2', username: 'u2', role: 'attendee' }) },
    })
    const c3 = await trackClient({
      auth: { token: signToken({ userId: '3', username: 'u3', role: 'attendee' }) },
    })

    c1.emit('join-room', 'room-cap')
    await onceEvent(c1, 'participants-list')
    c2.emit('join-room', 'room-cap')
    await onceEvent(c2, 'participants-list')

    const errP = onceEvent(c3, 'signaling-error')
    c3.emit('join-room', 'room-cap')
    const err = await errP
    assert.match(err.message, /maximum capacity/i)
  })

  it('allows a client to send 20 messages within the 1-second window', async () => {
    const alice = await trackClient({
      auth: { token: signToken({ userId: '1', username: 'alice', role: 'host' }) },
    })
    const bob = await trackClient({
      auth: { token: signToken({ userId: '2', username: 'bob', role: 'attendee' }) },
    })

    bob.emit('join-room', 'room-rate-20')
    await onceEvent(bob, 'participants-list')

    let receivedByBob = 0
    bob.on('ice-candidate', () => {
      receivedByBob += 1
    })

    let errors = 0
    alice.on('signaling-error', () => {
      errors += 1
    })

    // 1 join-room + 19 ice-candidate = 20 messages in window
    alice.emit('join-room', 'room-rate-20')
    await onceEvent(alice, 'participants-list')

    for (let i = 0; i < 19; i += 1) {
      alice.emit('ice-candidate', {
        targetId: '2',
        candidate: { candidate: `candidate:${i} 1 udp 1 127.0.0.1 9999 typ host` },
      })
    }

    await new Promise((r) => setTimeout(r, 150))
    assert.equal(errors, 0)
    assert.equal(receivedByBob, 19)
  })

  it('rejects the 21st message within the 1-second window with signaling-error', async () => {
    const alice = await trackClient({
      auth: { token: signToken({ userId: '1', username: 'alice', role: 'host' }) },
    })
    const bob = await trackClient({
      auth: { token: signToken({ userId: '2', username: 'bob', role: 'attendee' }) },
    })

    bob.emit('join-room', 'room-rate-21')
    await onceEvent(bob, 'participants-list')

    alice.emit('join-room', 'room-rate-21')
    await onceEvent(alice, 'participants-list')

    for (let i = 0; i < 19; i += 1) {
      alice.emit('ice-candidate', {
        targetId: '2',
        candidate: { candidate: `candidate:${i} 1 udp 1 127.0.0.1 9999 typ host` },
      })
    }

    const rateErrP = onceEvent(alice, 'signaling-error')
    alice.emit('offer', { targetId: '2', sdp: { type: 'offer', sdp: 'v=0-blocked' } })
    const rateErr = await rateErrP

    assert.equal(rateErr.event, 'offer')
    assert.match(rateErr.message, /rate limit exceeded/i)
    await expectNoEvent(bob, 'offer', 120)
  })

  it('maintains an independent rate limit for each client', async () => {
    const alice = await trackClient({
      auth: { token: signToken({ userId: '1', username: 'alice', role: 'host' }) },
    })
    const bob = await trackClient({
      auth: { token: signToken({ userId: '2', username: 'bob', role: 'attendee' }) },
    })

    bob.emit('join-room', 'room-rate-indep')
    await onceEvent(bob, 'participants-list')

    alice.emit('join-room', 'room-rate-indep')
    await onceEvent(alice, 'participants-list')

    for (let i = 0; i < 19; i += 1) {
      alice.emit('ice-candidate', {
        targetId: '2',
        candidate: { candidate: `candidate:${i} 1 udp 1 127.0.0.1 9999 typ host` },
      })
    }

    const aliceErrP = onceEvent(alice, 'signaling-error')
    alice.emit('offer', { targetId: '2', sdp: { type: 'offer', sdp: 'v=0-blocked' } })
    await aliceErrP

    // Bob's independent budget must still allow signaling to Alice
    let bobErrs = 0
    bob.on('signaling-error', () => {
      bobErrs += 1
    })

    const aliceReceivesAnswerP = onceEvent(alice, 'answer')
    bob.emit('answer', { targetId: '1', sdp: { type: 'answer', sdp: 'v=0-ok' } })
    const ans = await aliceReceivesAnswerP

    assert.equal(bobErrs, 0)
    assert.deepEqual(ans, { sourceId: '2', sdp: { type: 'answer', sdp: 'v=0-ok' } })
  })

  it('cleans up per-client rate-limit state after disconnect', async () => {
    const alice = await trackClient({
      auth: { token: signToken({ userId: '1', username: 'alice', role: 'host' }) },
    })

    const aliceSocketId = alice.id
    alice.emit('join-room', 'room-rate-cleanup')
    await onceEvent(alice, 'participants-list')

    assert.equal(serverCtx.clientRateLimits.has(aliceSocketId), true)

    alice.disconnect()
    await new Promise((r) => setTimeout(r, 80))

    assert.equal(serverCtx.clientRateLimits.has(aliceSocketId), false)
  })

  it('resumes normal signaling after the 1-second rate-limit window resets', async () => {
    const alice = await trackClient({
      auth: { token: signToken({ userId: '1', username: 'alice', role: 'host' }) },
    })
    const bob = await trackClient({
      auth: { token: signToken({ userId: '2', username: 'bob', role: 'attendee' }) },
    })

    bob.emit('join-room', 'room-rate-reset')
    await onceEvent(bob, 'participants-list')

    alice.emit('join-room', 'room-rate-reset')
    await onceEvent(alice, 'participants-list')

    for (let i = 0; i < 19; i += 1) {
      alice.emit('ice-candidate', {
        targetId: '2',
        candidate: { candidate: `candidate:${i} 1 udp 1 127.0.0.1 9999 typ host` },
      })
    }

    const rateErrP = onceEvent(alice, 'signaling-error')
    alice.emit('offer', { targetId: '2', sdp: { type: 'offer', sdp: 'v=0-blocked' } })
    await rateErrP

    // Wait past the 1000ms sliding window
    await new Promise((r) => setTimeout(r, 1080))

    const bobOfferP = onceEvent(bob, 'offer')
    alice.emit('offer', { targetId: '2', sdp: { type: 'offer', sdp: 'v=0-recovered' } })
    const recoveredOffer = await bobOfferP

    assert.deepEqual(recoveredOffer, {
      sourceId: '1',
      sdp: { type: 'offer', sdp: 'v=0-recovered' },
    })
  })
})
