import { useCallback, useEffect, useRef, useState } from 'react'
import type { SignalingSocket } from '../lib/socket'

export interface RemotePeerState {
  userId: string
  username: string
  role?: string
  stream: MediaStream | null
  connectionState: RTCPeerConnectionState | 'new'
  iceConnectionState: RTCIceConnectionState | 'new'
  hasVideo: boolean
  micEnabled: boolean
  cameraEnabled: boolean
  isScreenSharing: boolean
}

interface PeerDiscoveryPayload {
  userId: string
  username: string
  role?: string
}

interface TurnConfigPayload {
  urls?: string[]
  username?: string
  credential?: string
}

interface MediaStateMessage {
  type: 'media-state'
  micEnabled: boolean
  cameraEnabled: boolean
  isScreenSharing: boolean
}

export interface UseWebRTCOptions {
  roomId: string
  userId: string
  socket: SignalingSocket | null
}

export interface UseWebRTCResult {
  localStream: MediaStream | null
  screenStream: MediaStream | null
  mediaReady: boolean
  mediaError: string | null
  screenShareError: string | null
  isMicEnabled: boolean
  isCameraEnabled: boolean
  isScreenSharing: boolean
  remotePeers: RemotePeerState[]
  toggleMic: () => void
  toggleCamera: () => void
  toggleScreenShare: () => Promise<void>
  cleanupMediaAndPeers: () => void
  getPeerDebugSnapshot: () => Array<{
    peerId: string
    connectionState: RTCPeerConnectionState
    iceConnectionState: RTCIceConnectionState
    signalingState: RTCSignalingState
  }>
}

const DEFAULT_ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }]
const MEDIA_CHANNEL_LABEL = 'relay-media-state'
const ICE_PACER_MAX_PER_SEC = 12
const ICE_PACER_INTERVAL_MS = 85

function toSessionDescription(sdp: RTCSessionDescriptionInit): RTCSessionDescriptionInit {
  if (typeof RTCSessionDescription !== 'undefined') {
    return new RTCSessionDescription(sdp)
  }
  return sdp
}

function toIceCandidate(candidate: RTCIceCandidateInit): RTCIceCandidateInit {
  if (typeof RTCIceCandidate !== 'undefined') {
    return new RTCIceCandidate(candidate)
  }
  return candidate
}

function findSenderByKind(
  pc: RTCPeerConnection,
  kind: 'audio' | 'video',
): RTCRtpSender | undefined {
  const direct = pc.getSenders().find((sender) => sender.track?.kind === kind)
  if (direct) return direct

  if (typeof pc.getTransceivers === 'function') {
    const transceiver = pc.getTransceivers().find(
      (item) => item.receiver?.track?.kind === kind || item.sender?.track?.kind === kind,
    )
    return transceiver?.sender
  }

  return undefined
}

function defaultPeerState(
  peerId: string,
  username?: string,
  role?: string,
  pc?: RTCPeerConnection,
): RemotePeerState {
  return {
    userId: peerId,
    username: username ?? `Participant ${peerId}`,
    role,
    stream: null,
    connectionState: pc?.connectionState ?? 'new',
    iceConnectionState: pc?.iceConnectionState ?? 'new',
    hasVideo: false,
    micEnabled: true,
    cameraEnabled: true,
    isScreenSharing: false,
  }
}

export function useWebRTC({ roomId, userId, socket }: UseWebRTCOptions): UseWebRTCResult {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null)
  const [screenStream, setScreenStream] = useState<MediaStream | null>(null)
  const [mediaReady, setMediaReady] = useState(false)
  const [mediaError, setMediaError] = useState<string | null>(null)
  const [screenShareError, setScreenShareError] = useState<string | null>(null)
  const [isMicEnabled, setIsMicEnabled] = useState(false)
  const [isCameraEnabled, setIsCameraEnabled] = useState(false)
  const [isScreenSharing, setIsScreenSharing] = useState(false)
  const [remotePeersMap, setRemotePeersMap] = useState<Record<string, RemotePeerState>>({})

  const localStreamRef = useRef<MediaStream | null>(null)
  const screenStreamRef = useRef<MediaStream | null>(null)
  const isMicEnabledRef = useRef(false)
  const isCameraEnabledRef = useRef(false)
  const isScreenSharingRef = useRef(false)
  const screenEndedCleanupRef = useRef<(() => void) | null>(null)

  const peersRef = useRef<Map<string, RTCPeerConnection>>(new Map())
  const dataChannelsRef = useRef<Map<string, RTCDataChannel>>(new Map())
  const pendingCandidatesRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map())
  const makingOfferRef = useRef<Map<string, boolean>>(new Map())
  const iceServersRef = useRef<RTCIceServer[]>(DEFAULT_ICE_SERVERS)
  const socketRef = useRef<SignalingSocket | null>(null)
  const outboundIceQueueRef = useRef<Array<{ targetId: string; candidate: RTCIceCandidateInit }>>([])
  const outboundTimestampsRef = useRef<number[]>([])
  const iceFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    socketRef.current = socket
  }, [socket])

  const flushOutboundIceQueue = useCallback(() => {
    if (iceFlushTimerRef.current) {
      clearTimeout(iceFlushTimerRef.current)
      iceFlushTimerRef.current = null
    }

    const activeSocket = socketRef.current
    if (!activeSocket || outboundIceQueueRef.current.length === 0) return

    const now = Date.now()
    outboundTimestampsRef.current = outboundTimestampsRef.current.filter((t) => now - t < 1000)

    while (
      outboundIceQueueRef.current.length > 0 &&
      outboundTimestampsRef.current.length < ICE_PACER_MAX_PER_SEC
    ) {
      const item = outboundIceQueueRef.current.shift()!
      if (!peersRef.current.has(item.targetId)) continue
      outboundTimestampsRef.current.push(now)
      activeSocket.emit('ice-candidate', {
        targetId: item.targetId,
        roomId,
        candidate: item.candidate,
      })
    }

    if (outboundIceQueueRef.current.length > 0) {
      iceFlushTimerRef.current = setTimeout(() => {
        flushOutboundIceQueue()
      }, ICE_PACER_INTERVAL_MS)
    }
  }, [roomId])

  const enqueueOutboundIceCandidate = useCallback(
    (targetId: string, candidate: RTCIceCandidateInit) => {
      outboundIceQueueRef.current.push({ targetId, candidate })
      flushOutboundIceQueue()
    },
    [flushOutboundIceQueue],
  )

  const upsertPeerState = useCallback(
    (peerId: string, updater: (prev: RemotePeerState | undefined) => RemotePeerState) => {
      setRemotePeersMap((prev) => ({
        ...prev,
        [peerId]: updater(prev[peerId]),
      }))
    },
    [],
  )

  const sendMediaStateToChannel = useCallback((channel: RTCDataChannel | undefined) => {
    if (!channel || channel.readyState !== 'open') return
    const payload: MediaStateMessage = {
      type: 'media-state',
      micEnabled: isMicEnabledRef.current,
      cameraEnabled: isCameraEnabledRef.current,
      isScreenSharing: isScreenSharingRef.current,
    }
    try {
      channel.send(JSON.stringify(payload))
    } catch {
      // Ignore closed/closing data channel send races
    }
  }, [])

  const broadcastMediaStateToPeers = useCallback(() => {
    for (const channel of dataChannelsRef.current.values()) {
      sendMediaStateToChannel(channel)
    }
  }, [sendMediaStateToChannel])

  const bindDataChannel = useCallback(
    (peerId: string, channel: RTCDataChannel) => {
      dataChannelsRef.current.set(peerId, channel)

      channel.onopen = () => {
        sendMediaStateToChannel(channel)
      }

      channel.onmessage = (event) => {
        if (typeof event.data !== 'string') return
        try {
          const parsed = JSON.parse(event.data) as Partial<MediaStateMessage>
          if (parsed?.type !== 'media-state') return
          upsertPeerState(peerId, (prev) => ({
            ...(prev ?? defaultPeerState(peerId)),
            micEnabled:
              typeof parsed.micEnabled === 'boolean'
                ? parsed.micEnabled
                : (prev?.micEnabled ?? true),
            cameraEnabled:
              typeof parsed.cameraEnabled === 'boolean'
                ? parsed.cameraEnabled
                : (prev?.cameraEnabled ?? true),
            isScreenSharing:
              typeof parsed.isScreenSharing === 'boolean'
                ? parsed.isScreenSharing
                : (prev?.isScreenSharing ?? false),
          }))
        } catch {
          // Ignore malformed data channel payloads
        }
      }

      channel.onclose = () => {
        if (dataChannelsRef.current.get(peerId) === channel) {
          dataChannelsRef.current.delete(peerId)
        }
      }
    },
    [sendMediaStateToChannel, upsertPeerState],
  )

  const removePeerConnection = useCallback((peerId: string) => {
    const channel = dataChannelsRef.current.get(peerId)
    if (channel) {
      channel.onopen = null
      channel.onmessage = null
      channel.onclose = null
      try {
        channel.close()
      } catch {
        // Ignore already-closed channels
      }
      dataChannelsRef.current.delete(peerId)
    }

    const pc = peersRef.current.get(peerId)
    if (pc) {
      pc.onicecandidate = null
      pc.ontrack = null
      pc.ondatachannel = null
      pc.onconnectionstatechange = null
      pc.oniceconnectionstatechange = null
      pc.close()
      peersRef.current.delete(peerId)
    }
    pendingCandidatesRef.current.delete(peerId)
    makingOfferRef.current.delete(peerId)
    outboundIceQueueRef.current = outboundIceQueueRef.current.filter(
      (item) => item.targetId !== peerId,
    )
    setRemotePeersMap((prev) => {
      if (!(peerId in prev)) return prev
      const next = { ...prev }
      delete next[peerId]
      return next
    })
  }, [])

  const flushPendingCandidates = useCallback(async (peerId: string, pc: RTCPeerConnection) => {
    const queued = pendingCandidatesRef.current.get(peerId)
    if (!queued || queued.length === 0) return
    pendingCandidatesRef.current.delete(peerId)

    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(toIceCandidate(candidate))
      } catch (err) {
        console.error('Failed to add queued ICE candidate:', err)
      }
    }
  }, [])

  const attachLocalTracks = useCallback((pc: RTCPeerConnection) => {
    const camStream = localStreamRef.current
    const activeScreen = isScreenSharingRef.current ? screenStreamRef.current : null

    if (camStream) {
      for (const audioTrack of camStream.getAudioTracks()) {
        const hasSender = pc.getSenders().some((s) => s.track === audioTrack)
        if (!hasSender) {
          pc.addTrack(audioTrack, camStream)
        }
      }
    }

    const activeVideoTrack = activeScreen?.getVideoTracks()[0] ?? camStream?.getVideoTracks()[0]
    const activeVideoStream = activeScreen ?? camStream
    if (activeVideoTrack && activeVideoStream) {
      const hasSender = pc.getSenders().some((s) => s.track?.kind === 'video')
      if (!hasSender) {
        pc.addTrack(activeVideoTrack, activeVideoStream)
      }
    }
  }, [])

  const ensurePeerConnection = useCallback(
    (peerId: string, peerUsername?: string, peerRole?: string): RTCPeerConnection => {
      const existing = peersRef.current.get(peerId)
      if (existing && existing.connectionState !== 'closed') {
        if (peerUsername) {
          upsertPeerState(peerId, (prev) => ({
            ...(prev ?? defaultPeerState(peerId, peerUsername, peerRole, existing)),
            username: peerUsername,
            role: peerRole ?? prev?.role,
          }))
        }
        return existing
      }

      if (existing) {
        removePeerConnection(peerId)
      }

      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current })
      peersRef.current.set(peerId, pc)

      upsertPeerState(peerId, (prev) => ({
        ...(prev ?? defaultPeerState(peerId, peerUsername, peerRole, pc)),
        username: peerUsername ?? prev?.username ?? `Participant ${peerId}`,
        role: peerRole ?? prev?.role,
        connectionState: pc.connectionState ?? 'new',
        iceConnectionState: pc.iceConnectionState ?? 'new',
      }))

      attachLocalTracks(pc)

      pc.ondatachannel = (event) => {
        if (event.channel?.label === MEDIA_CHANNEL_LABEL) {
          bindDataChannel(peerId, event.channel)
        }
      }

      pc.onicecandidate = (event) => {
        const activeSocket = socketRef.current
        if (!event.candidate || !activeSocket) return
        const serialized =
          typeof event.candidate.toJSON === 'function'
            ? event.candidate.toJSON()
            : event.candidate
        enqueueOutboundIceCandidate(peerId, serialized)
      }

      pc.ontrack = (event) => {
        upsertPeerState(peerId, (prev) => {
          const base = prev ?? defaultPeerState(peerId, peerUsername, peerRole, pc)
          let nextStream = event.streams?.[0] ?? base.stream ?? null
          if (!nextStream) {
            nextStream = new MediaStream([event.track])
          } else if (
            typeof nextStream.getTracks === 'function' &&
            !nextStream.getTracks().some((t) => t.id === event.track.id)
          ) {
            nextStream.addTrack(event.track)
          }

          const hasVideo =
            typeof nextStream.getVideoTracks === 'function'
              ? nextStream.getVideoTracks().some((t) => t.readyState !== 'ended')
              : event.track.kind === 'video'

          return {
            ...base,
            stream: nextStream,
            connectionState: pc.connectionState ?? base.connectionState,
            iceConnectionState: pc.iceConnectionState ?? base.iceConnectionState,
            hasVideo,
          }
        })
      }

      const syncConnectionStates = () => {
        const connState = pc.connectionState
        const iceState = pc.iceConnectionState ?? 'new'
        upsertPeerState(peerId, (prev) => ({
          ...(prev ?? defaultPeerState(peerId, peerUsername, peerRole, pc)),
          connectionState: connState,
          iceConnectionState: iceState,
        }))
        if (
          (connState === 'failed' || iceState === 'failed') &&
          typeof pc.restartIce === 'function'
        ) {
          pc.restartIce()
        }
      }

      pc.onconnectionstatechange = syncConnectionStates
      pc.oniceconnectionstatechange = syncConnectionStates

      return pc
    },
    [attachLocalTracks, bindDataChannel, enqueueOutboundIceCandidate, removePeerConnection, roomId, upsertPeerState],
  )

  const createAndSendOffer = useCallback(
    async (
      peerId: string,
      peerUsername?: string,
      peerRole?: string,
      options: { forceRenegotiate?: boolean; iceRestart?: boolean } = {},
    ) => {
      const activeSocket = socketRef.current
      if (!activeSocket || peerId === userId) return
      if (makingOfferRef.current.get(peerId)) return

      const existing = peersRef.current.get(peerId)
      if (
        existing &&
        !options.forceRenegotiate &&
        !options.iceRestart &&
        (existing.signalingState === 'have-local-offer' ||
          (existing.signalingState === 'stable' &&
            (existing.connectionState === 'connected' || existing.connectionState === 'connecting')))
      ) {
        return
      }

      const pc = ensurePeerConnection(peerId, peerUsername, peerRole)
      makingOfferRef.current.set(peerId, true)

      try {
        if (!dataChannelsRef.current.has(peerId) && typeof pc.createDataChannel === 'function') {
          const channel = pc.createDataChannel(MEDIA_CHANNEL_LABEL)
          bindDataChannel(peerId, channel)
        }

        if (typeof pc.addTransceiver === 'function') {
          if (!findSenderByKind(pc, 'video')) {
            pc.addTransceiver('video', { direction: 'recvonly' })
          }
          if (!findSenderByKind(pc, 'audio')) {
            pc.addTransceiver('audio', { direction: 'recvonly' })
          }
        }

        const offer = await pc.createOffer(
          options.iceRestart ? { iceRestart: true } : undefined,
        )
        await pc.setLocalDescription(offer)
        activeSocket.emit('offer', {
          targetId: peerId,
          roomId,
          sdp: pc.localDescription ?? offer,
        })
      } catch (err) {
        console.error('Failed to create/send offer:', err)
      } finally {
        makingOfferRef.current.set(peerId, false)
      }
    },
    [bindDataChannel, ensurePeerConnection, roomId, userId],
  )

  const stopScreenShare = useCallback(async () => {
    if (screenEndedCleanupRef.current) {
      screenEndedCleanupRef.current()
      screenEndedCleanupRef.current = null
    }

    const activeScreen = screenStreamRef.current
    if (activeScreen) {
      activeScreen.getTracks().forEach((track) => track.stop())
    }

    screenStreamRef.current = null
    isScreenSharingRef.current = false
    setScreenStream(null)
    setIsScreenSharing(false)
    broadcastMediaStateToPeers()

    const cameraTrack = localStreamRef.current?.getVideoTracks()[0] ?? null
    for (const pc of peersRef.current.values()) {
      const videoSender = findSenderByKind(pc, 'video')
      if (videoSender) {
        try {
          await videoSender.replaceTrack(cameraTrack)
        } catch (err) {
          console.error('Failed to restore camera track:', err)
        }
      }
    }
  }, [broadcastMediaStateToPeers])

  const startScreenShare = useCallback(async () => {
    setScreenShareError(null)
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setScreenShareError('Screen sharing is not supported in this browser.')
      return
    }

    try {
      const screenMedia = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      })

      const screenTrack = screenMedia.getVideoTracks()[0]
      if (!screenTrack) {
        screenMedia.getTracks().forEach((t) => t.stop())
        return
      }

      screenStreamRef.current = screenMedia
      isScreenSharingRef.current = true
      setScreenStream(screenMedia)
      setIsScreenSharing(true)
      broadcastMediaStateToPeers()

      const onNativeEnded = () => {
        void stopScreenShare()
      }
      screenTrack.addEventListener('ended', onNativeEnded, { once: true })
      screenEndedCleanupRef.current = () => {
        screenTrack.removeEventListener('ended', onNativeEnded)
      }

      for (const [peerId, pc] of peersRef.current.entries()) {
        const videoSender = findSenderByKind(pc, 'video')
        if (videoSender) {
          try {
            await videoSender.replaceTrack(screenTrack)
            const matchingTransceiver =
              typeof pc.getTransceivers === 'function'
                ? pc.getTransceivers().find((t) => t.sender === videoSender)
                : undefined
            if (matchingTransceiver && matchingTransceiver.direction === 'recvonly') {
              matchingTransceiver.direction = 'sendrecv'
              await createAndSendOffer(peerId, undefined, undefined, { forceRenegotiate: true })
            }
          } catch (err) {
            console.error('Failed to replace track with screen share:', err)
          }
        } else {
          pc.addTrack(screenTrack, screenMedia)
          await createAndSendOffer(peerId, undefined, undefined, { forceRenegotiate: true })
        }
      }
    } catch (err) {
      const errName = err instanceof Error ? err.name : ''
      if (errName === 'NotAllowedError' || errName === 'AbortError') {
        setScreenShareError('Screen sharing permission was cancelled or denied.')
      } else {
        setScreenShareError('Unable to start screen sharing.')
      }
    }
  }, [broadcastMediaStateToPeers, createAndSendOffer, stopScreenShare])

  const toggleScreenShare = useCallback(async () => {
    if (isScreenSharingRef.current) {
      await stopScreenShare()
    } else {
      await startScreenShare()
    }
  }, [startScreenShare, stopScreenShare])

  const toggleMic = useCallback(() => {
    const stream = localStreamRef.current
    if (!stream) return
    const audioTracks = stream.getAudioTracks()
    if (audioTracks.length === 0) return

    const nextEnabled = !audioTracks[0].enabled
    audioTracks.forEach((track) => {
      track.enabled = nextEnabled
    })
    isMicEnabledRef.current = nextEnabled
    setIsMicEnabled(nextEnabled)
    broadcastMediaStateToPeers()
  }, [broadcastMediaStateToPeers])

  const toggleCamera = useCallback(() => {
    const stream = localStreamRef.current
    if (!stream) return
    const videoTracks = stream.getVideoTracks()
    if (videoTracks.length === 0) return

    const nextEnabled = !videoTracks[0].enabled
    videoTracks.forEach((track) => {
      track.enabled = nextEnabled
    })
    isCameraEnabledRef.current = nextEnabled
    setIsCameraEnabled(nextEnabled)
    broadcastMediaStateToPeers()
  }, [broadcastMediaStateToPeers])

  const cleanupMediaAndPeers = useCallback(() => {
    if (screenEndedCleanupRef.current) {
      screenEndedCleanupRef.current()
      screenEndedCleanupRef.current = null
    }

    screenStreamRef.current?.getTracks().forEach((track) => track.stop())
    screenStreamRef.current = null
    isScreenSharingRef.current = false
    setScreenStream(null)
    setIsScreenSharing(false)

    localStreamRef.current?.getTracks().forEach((track) => track.stop())
    localStreamRef.current = null
    setLocalStream(null)
    isMicEnabledRef.current = false
    isCameraEnabledRef.current = false
    setIsMicEnabled(false)
    setIsCameraEnabled(false)

    if (iceFlushTimerRef.current) {
      clearTimeout(iceFlushTimerRef.current)
      iceFlushTimerRef.current = null
    }
    outboundIceQueueRef.current = []
    outboundTimestampsRef.current = []

    for (const peerId of Array.from(peersRef.current.keys())) {
      removePeerConnection(peerId)
    }
    setRemotePeersMap({})
  }, [removePeerConnection])

  const getPeerDebugSnapshot = useCallback(() => {
    return Array.from(peersRef.current.entries()).map(([peerId, pc]) => ({
      peerId,
      connectionState: pc.connectionState,
      iceConnectionState: pc.iceConnectionState ?? 'new',
      signalingState: pc.signalingState,
    }))
  }, [])

  // Initialize local camera/microphone safely on mount.
  useEffect(() => {
    let cancelled = false

    async function initMedia() {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) {
          setMediaError('Camera and microphone APIs are unavailable in this browser.')
          setMediaReady(true)
        }
        return
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true })
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }
        const micOn = stream.getAudioTracks().some((t) => t.enabled)
        const camOn = stream.getVideoTracks().some((t) => t.enabled)
        localStreamRef.current = stream
        isMicEnabledRef.current = micOn
        isCameraEnabledRef.current = camOn
        setLocalStream(stream)
        setIsMicEnabled(micOn)
        setIsCameraEnabled(camOn)
        setMediaError(null)
        setMediaReady(true)
      } catch (err) {
        if (cancelled) return
        const name = err instanceof Error ? err.name : ''
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          setMediaError(
            'Camera and microphone permission denied. You can still view peers and use the whiteboard.',
          )
          setMediaReady(true)
          return
        }

        // Fallback to audio-only when no camera is available.
        try {
          const audioStream = await navigator.mediaDevices.getUserMedia({
            video: false,
            audio: true,
          })
          if (cancelled) {
            audioStream.getTracks().forEach((track) => track.stop())
            return
          }
          const micOn = audioStream.getAudioTracks().some((t) => t.enabled)
          localStreamRef.current = audioStream
          isMicEnabledRef.current = micOn
          isCameraEnabledRef.current = false
          setLocalStream(audioStream)
          setIsMicEnabled(micOn)
          setIsCameraEnabled(false)
          setMediaError('No camera detected. Joined with microphone only.')
          setMediaReady(true)
        } catch {
          if (!cancelled) {
            isMicEnabledRef.current = false
            isCameraEnabledRef.current = false
            setMediaError('Camera and microphone unavailable. Joined in view-only mode.')
            setMediaReady(true)
          }
        }
      }
    }

    void initMedia()

    return () => {
      cancelled = true
      cleanupMediaAndPeers()
    }
  }, [cleanupMediaAndPeers])

  // Register WebRTC signaling listeners whenever socket is ready.
  useEffect(() => {
    if (!socket) return

    const handleTurnConfig = (config: TurnConfigPayload) => {
      if (config && Array.isArray(config.urls) && config.urls.length > 0) {
        const turnEntry: RTCIceServer = { urls: config.urls }
        if (config.username && config.credential) {
          turnEntry.username = config.username
          turnEntry.credential = config.credential
        }
        iceServersRef.current = [...DEFAULT_ICE_SERVERS, turnEntry]
      } else {
        iceServersRef.current = DEFAULT_ICE_SERVERS
      }
    }

    const handleParticipantsList = (participants: PeerDiscoveryPayload[]) => {
      if (!Array.isArray(participants)) return
      for (const peer of participants) {
        if (!peer?.userId || peer.userId === userId) continue
        void createAndSendOffer(peer.userId, peer.username, peer.role)
      }
    }

    const handleUserJoined = (peer: PeerDiscoveryPayload) => {
      if (!peer?.userId || peer.userId === userId) return
      ensurePeerConnection(peer.userId, peer.username, peer.role)
    }

    const handleUserLeft = (peer: { userId?: string }) => {
      if (!peer?.userId) return
      removePeerConnection(peer.userId)
    }

    const handleOffer = async (data: { sourceId?: string; sdp?: RTCSessionDescriptionInit }) => {
      if (!data?.sourceId || data.sourceId === userId || !data.sdp) return
      const pc = ensurePeerConnection(data.sourceId)

      try {
        if (pc.signalingState !== 'stable') {
          const isPolite = userId < data.sourceId
          if (!isPolite) return
          await pc.setLocalDescription({ type: 'rollback' } as RTCSessionDescriptionInit)
        }

        await pc.setRemoteDescription(toSessionDescription(data.sdp))
        await flushPendingCandidates(data.sourceId, pc)

        const answer = await pc.createAnswer()
        await pc.setLocalDescription(answer)
        socket.emit('answer', {
          targetId: data.sourceId,
          roomId,
          sdp: pc.localDescription ?? answer,
        })
      } catch (err) {
        console.error('Error handling WebRTC offer:', err)
      }
    }

    const handleAnswer = async (data: { sourceId?: string; sdp?: RTCSessionDescriptionInit }) => {
      if (!data?.sourceId || data.sourceId === userId || !data.sdp) return
      const pc = peersRef.current.get(data.sourceId)
      if (!pc) return
      if (pc.signalingState !== 'have-local-offer') return

      try {
        await pc.setRemoteDescription(toSessionDescription(data.sdp))
        await flushPendingCandidates(data.sourceId, pc)
      } catch (err) {
        console.error('Error handling WebRTC answer:', err)
      }
    }

    const handleIceCandidate = async (data: {
      sourceId?: string
      candidate?: RTCIceCandidateInit
    }) => {
      if (!data?.sourceId || data.sourceId === userId || !data.candidate) return
      const pc = peersRef.current.get(data.sourceId)

      if (!pc || !pc.remoteDescription) {
        const queued = pendingCandidatesRef.current.get(data.sourceId) ?? []
        queued.push(data.candidate)
        pendingCandidatesRef.current.set(data.sourceId, queued)
        return
      }

      try {
        await pc.addIceCandidate(toIceCandidate(data.candidate))
      } catch (err) {
        console.error('Error adding ICE candidate:', err)
      }
    }

    socket.on('turn-config', handleTurnConfig)
    socket.on('participants-list', handleParticipantsList)
    socket.on('user-joined', handleUserJoined)
    socket.on('user-left', handleUserLeft)
    socket.on('offer', handleOffer)
    socket.on('answer', handleAnswer)
    socket.on('ice-candidate', handleIceCandidate)

    return () => {
      socket.off('turn-config', handleTurnConfig)
      socket.off('participants-list', handleParticipantsList)
      socket.off('user-joined', handleUserJoined)
      socket.off('user-left', handleUserLeft)
      socket.off('offer', handleOffer)
      socket.off('answer', handleAnswer)
      socket.off('ice-candidate', handleIceCandidate)
    }
  }, [
    socket,
    roomId,
    userId,
    ensurePeerConnection,
    createAndSendOffer,
    removePeerConnection,
    flushPendingCandidates,
  ])

  return {
    localStream,
    screenStream,
    mediaReady,
    mediaError,
    screenShareError,
    isMicEnabled,
    isCameraEnabled,
    isScreenSharing,
    remotePeers: Object.values(remotePeersMap),
    toggleMic,
    toggleCamera,
    toggleScreenShare,
    cleanupMediaAndPeers,
    getPeerDebugSnapshot,
  }
}
