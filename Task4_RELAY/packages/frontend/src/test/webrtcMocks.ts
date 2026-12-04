import { vi } from 'vitest'

type Handler = (...args: any[]) => void

export class FakeSocket {
  connected = false
  auth: Record<string, unknown> = {}
  emitted: Array<{ event: string; args: unknown[] }> = []
  connectCalls = 0
  disconnectCalls = 0
  private listeners = new Map<string, Set<Handler>>()

  io = {
    listeners: new Map<string, Set<Handler>>(),
    on: (event: string, handler: Handler) => {
      if (!this.io.listeners.has(event)) this.io.listeners.set(event, new Set())
      this.io.listeners.get(event)!.add(handler)
    },
    off: (event: string, handler?: Handler) => {
      if (!handler) {
        this.io.listeners.delete(event)
        return
      }
      this.io.listeners.get(event)?.delete(handler)
    },
    trigger: (event: string, ...args: unknown[]) => {
      this.io.listeners.get(event)?.forEach((h) => h(...args))
    },
  }

  on(event: string, handler: Handler) {
    if (!this.listeners.has(event)) this.listeners.set(event, new Set())
    this.listeners.get(event)!.add(handler)
    return this
  }

  off(event: string, handler?: Handler) {
    if (!handler) {
      this.listeners.delete(event)
      return this
    }
    this.listeners.get(event)?.delete(handler)
    return this
  }

  removeAllListeners() {
    this.listeners.clear()
    return this
  }

  emit(event: string, ...args: unknown[]) {
    this.emitted.push({ event, args })
    return true
  }

  connect() {
    this.connectCalls += 1
    this.connected = true
    this.trigger('connect')
    return this
  }

  disconnect() {
    this.disconnectCalls += 1
    const wasConnected = this.connected
    this.connected = false
    if (wasConnected) {
      this.trigger('disconnect', 'io client disconnect')
    }
    return this
  }

  trigger(event: string, ...args: unknown[]) {
    this.listeners.get(event)?.forEach((h) => h(...args))
  }
}

export class MockMediaStreamTrack {
  id: string
  kind: 'audio' | 'video'
  enabled = true
  readyState: MediaStreamTrackState = 'live'
  stopCalls = 0
  private endedListeners = new Set<() => void>()

  constructor(kind: 'audio' | 'video', id = `${kind}-${Math.random().toString(36).slice(2, 7)}`) {
    this.kind = kind
    this.id = id
  }

  stop() {
    this.stopCalls += 1
    this.readyState = 'ended'
  }

  addEventListener(type: string, listener: () => void) {
    if (type === 'ended') this.endedListeners.add(listener)
  }

  removeEventListener(type: string, listener: () => void) {
    if (type === 'ended') this.endedListeners.delete(listener)
  }

  triggerEnded() {
    this.readyState = 'ended'
    this.endedListeners.forEach((listener) => listener())
  }
}

export class MockMediaStream {
  private tracks: MockMediaStreamTrack[]

  constructor(tracks: MockMediaStreamTrack[] = []) {
    this.tracks = [...tracks]
  }

  getTracks() {
    return [...this.tracks]
  }

  getVideoTracks() {
    return this.tracks.filter((t) => t.kind === 'video')
  }

  getAudioTracks() {
    return this.tracks.filter((t) => t.kind === 'audio')
  }

  addTrack(track: MockMediaStreamTrack) {
    if (!this.tracks.includes(track)) {
      this.tracks.push(track)
    }
  }
}

export class MockRTCPeerConnection {
  static instances: MockRTCPeerConnection[] = []

  config: RTCConfiguration
  signalingState: RTCSignalingState = 'stable'
  connectionState: RTCPeerConnectionState = 'new'
  iceConnectionState: RTCIceConnectionState = 'new'
  localDescription: RTCSessionDescriptionInit | null = null
  remoteDescription: RTCSessionDescriptionInit | null = null

  onicecandidate: ((ev: { candidate: RTCIceCandidateInit | null }) => void) | null = null
  ontrack: ((ev: { track: MockMediaStreamTrack; streams: MockMediaStream[] }) => void) | null = null
  ondatachannel: ((ev: { channel: RTCDataChannel }) => void) | null = null
  onconnectionstatechange: (() => void) | null = null
  oniceconnectionstatechange: (() => void) | null = null

  createdDataChannels: Array<{
    label: string
    readyState: RTCDataChannelState
    sent: string[]
    onopen: (() => void) | null
    onmessage: ((ev: { data: string }) => void) | null
    onclose: (() => void) | null
    send: (data: string) => void
    close: () => void
  }> = []

  senders: Array<{
    track: MockMediaStreamTrack | null
    replaceTrack: ReturnType<typeof vi.fn>
  }> = []
  transceivers: Array<{
    direction: RTCRtpTransceiverDirection
    sender: { track: MockMediaStreamTrack | null; replaceTrack: ReturnType<typeof vi.fn> }
    receiver: { track: { kind: 'audio' | 'video' } }
  }> = []

  addedIceCandidates: RTCIceCandidateInit[] = []
  closed = false

  constructor(config: RTCConfiguration = {}) {
    this.config = config
    MockRTCPeerConnection.instances.push(this)
  }

  addTrack(track: MockMediaStreamTrack, _stream: MockMediaStream) {
    const sender: {
      track: MockMediaStreamTrack | null
      replaceTrack: ReturnType<typeof vi.fn>
    } = {
      track,
      replaceTrack: vi.fn(async (nextTrack: MockMediaStreamTrack | null) => {
        sender.track = nextTrack
      }),
    }
    this.senders.push(sender)
    return sender as unknown as RTCRtpSender
  }

  addTransceiver(kind: 'audio' | 'video', init?: RTCRtpTransceiverInit) {
    const sender = {
      track: null as MockMediaStreamTrack | null,
      replaceTrack: vi.fn(async (nextTrack: MockMediaStreamTrack | null) => {
        sender.track = nextTrack
      }),
    }
    const transceiver = {
      direction: init?.direction ?? ('sendrecv' as RTCRtpTransceiverDirection),
      sender,
      receiver: { track: { kind } },
    }
    this.senders.push(sender)
    this.transceivers.push(transceiver)
    return transceiver as unknown as RTCRtpTransceiver
  }

  getSenders() {
    return this.senders as unknown as RTCRtpSender[]
  }

  getTransceivers() {
    return this.transceivers as unknown as RTCRtpTransceiver[]
  }

  createDataChannel(label: string) {
    const channel = {
      label,
      readyState: 'open' as RTCDataChannelState,
      sent: [] as string[],
      onopen: null as (() => void) | null,
      onmessage: null as ((ev: { data: string }) => void) | null,
      onclose: null as (() => void) | null,
      send: (data: string) => {
        channel.sent.push(data)
      },
      close: () => {
        channel.readyState = 'closed'
        channel.onclose?.()
      },
    }
    this.createdDataChannels.push(channel)
    return channel as unknown as RTCDataChannel
  }

  async createOffer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'offer', sdp: 'mock-offer-sdp' }
  }

  async createAnswer(): Promise<RTCSessionDescriptionInit> {
    return { type: 'answer', sdp: 'mock-answer-sdp' }
  }

  async setLocalDescription(desc: RTCSessionDescriptionInit) {
    this.localDescription = desc
    if (desc.type === 'offer') this.signalingState = 'have-local-offer'
    else if (desc.type === 'answer' || desc.type === 'rollback') this.signalingState = 'stable'
  }

  async setRemoteDescription(desc: RTCSessionDescriptionInit) {
    this.remoteDescription = desc
    if (desc.type === 'offer') this.signalingState = 'have-remote-offer'
    else if (desc.type === 'answer') this.signalingState = 'stable'
  }

  async addIceCandidate(candidate: RTCIceCandidateInit) {
    this.addedIceCandidates.push(candidate)
  }

  restartIce() {}

  close() {
    this.closed = true
    this.connectionState = 'closed'
  }

  emitRemoteTrack(track: MockMediaStreamTrack, stream?: MockMediaStream) {
    const remoteStream = stream ?? new MockMediaStream([track])
    this.connectionState = 'connected'
    this.ontrack?.({ track, streams: [remoteStream] })
    this.onconnectionstatechange?.()
  }

  emitIceCandidate(candidate: RTCIceCandidateInit | null) {
    this.onicecandidate?.({ candidate })
  }
}

export function createMockCanvasContext() {
  return {
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    lineWidth: 1,
    lineCap: 'round',
    lineJoin: 'round',
    strokeStyle: '#000',
    globalCompositeOperation: 'source-over',
  } as unknown as CanvasRenderingContext2D
}
