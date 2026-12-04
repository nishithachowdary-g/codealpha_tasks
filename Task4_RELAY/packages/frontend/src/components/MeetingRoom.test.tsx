import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAuthStore } from '../store/authStore'
import { createTestJwt } from '../test/jwtHelper'
import {
  createMockCanvasContext,
  FakeSocket,
  MockMediaStream,
  MockMediaStreamTrack,
  MockRTCPeerConnection,
} from '../test/webrtcMocks'
import { MeetingRoom } from './MeetingRoom'

let latestSocket: FakeSocket | null = null

vi.mock('../lib/socket', () => ({
  createAuthenticatedSocket: (token: string) => {
    const sock = new FakeSocket()
    sock.auth = { token }
    latestSocket = sock
    return sock
  },
}))

describe('MeetingRoom WebRTC, Screen Sharing, and Cleanup', () => {
  const futureExp = Math.floor(Date.now() / 1000) + 3600
  let camTrack: MockMediaStreamTrack
  let micTrack: MockMediaStreamTrack
  let screenTrack: MockMediaStreamTrack
  let getUserMediaMock: ReturnType<typeof vi.fn>
  let getDisplayMediaMock: ReturnType<typeof vi.fn>

  beforeEach(() => {
    latestSocket = null
    MockRTCPeerConnection.instances = []
    localStorage.clear()
    useAuthStore.getState().logout()

    const access = createTestJwt({ userId: '1', username: 'alice', role: 'host', exp: futureExp })
    const refresh = createTestJwt({ userId: '1', username: 'alice', role: 'host', exp: futureExp + 3600 })
    useAuthStore.getState().setTokens(access, refresh)

    camTrack = new MockMediaStreamTrack('video', 'cam-1')
    micTrack = new MockMediaStreamTrack('audio', 'mic-1')
    screenTrack = new MockMediaStreamTrack('video', 'screen-1')

    getUserMediaMock = vi.fn().mockResolvedValue(new MockMediaStream([camTrack, micTrack]))
    getDisplayMediaMock = vi.fn().mockResolvedValue(new MockMediaStream([screenTrack]))

    Object.defineProperty(globalThis, 'navigator', {
      value: {
        mediaDevices: {
          getUserMedia: getUserMediaMock,
          getDisplayMedia: getDisplayMediaMock,
        },
      },
      configurable: true,
      writable: true,
    })

    vi.stubGlobal('RTCPeerConnection', MockRTCPeerConnection)
    vi.stubGlobal('MediaStream', MockMediaStream)
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() =>
      createMockCanvasContext(),
    )
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(async () => {})
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  async function renderMeeting(onLeave = vi.fn()) {
    const utils = render(
      <MeetingRoom roomId="room-1" userId="1" username="alice" onLeave={onLeave} />,
    )
    await waitFor(() => {
      expect(latestSocket?.emitted.some((e) => e.event === 'join-room')).toBe(true)
    })
    return { ...utils, onLeave }
  }

  it('connects with JWT, discovers multiple participants, and manages multi-peer WebRTC offers/answers/ICE', async () => {
    await renderMeeting()

    expect(screen.getByTestId('connection-status')).toHaveTextContent('connected')

    await act(async () => {
      latestSocket!.trigger('turn-config', { urls: ['turn:turn.local:3478'] })
      latestSocket!.trigger('participants-list', [
        { userId: '1', username: 'alice' }, // self must be ignored
        { userId: '2', username: 'bob', role: 'attendee' },
        { userId: '3', username: 'carol', role: 'attendee' },
      ])
    })

    expect(MockRTCPeerConnection.instances).toHaveLength(2)
    expect(screen.getByTestId('remote-tile-2')).toHaveTextContent('bob')
    expect(screen.getByTestId('remote-tile-3')).toHaveTextContent('carol')

    const offers = latestSocket!.emitted.filter((e) => e.event === 'offer')
    expect(offers).toHaveLength(2)
    expect(offers[0].args[0]).toMatchObject({ targetId: '2', roomId: 'room-1' })
    expect(offers[1].args[0]).toMatchObject({ targetId: '3', roomId: 'room-1' })

    // ICE candidate arriving before remoteDescription is queued, then flushed on answer
    const bobPc = MockRTCPeerConnection.instances[0]
    await act(async () => {
      latestSocket!.trigger('ice-candidate', {
        sourceId: '2',
        candidate: { candidate: 'candidate:queued' },
      })
    })
    expect(bobPc.addedIceCandidates).toHaveLength(0)

    await act(async () => {
      latestSocket!.trigger('answer', {
        sourceId: '2',
        sdp: { type: 'answer', sdp: 'bob-answer-sdp' },
      })
    })
    expect(bobPc.addedIceCandidates).toEqual([{ candidate: 'candidate:queued' }])

    // Outbound ICE candidate includes targetId and roomId
    act(() => {
      bobPc.emitIceCandidate({ candidate: 'candidate:local' })
    })
    expect(latestSocket!.emitted).toContainEqual({
      event: 'ice-candidate',
      args: [{ targetId: '2', roomId: 'room-1', candidate: { candidate: 'candidate:local' } }],
    })

    // Remote track received renders video tile live
    const remoteBobVideo = new MockMediaStreamTrack('video', 'bob-vid')
    act(() => {
      bobPc.emitRemoteTrack(remoteBobVideo)
    })
    expect(screen.getByTestId('remote-tile-2')).toHaveTextContent('connected')

    // Peer 4 joins later -> waits for peer 4's offer and responds with answer
    await act(async () => {
      latestSocket!.trigger('user-joined', { userId: '4', username: 'dana', role: 'attendee' })
    })
    expect(MockRTCPeerConnection.instances).toHaveLength(3)
    expect(screen.getByTestId('remote-tile-4')).toHaveTextContent('dana')

    await act(async () => {
      latestSocket!.trigger('offer', {
        sourceId: '4',
        sdp: { type: 'offer', sdp: 'dana-offer-sdp' },
      })
    })
    expect(latestSocket!.emitted).toContainEqual({
      event: 'answer',
      args: [{ targetId: '4', roomId: 'room-1', sdp: { type: 'answer', sdp: 'mock-answer-sdp' } }],
    })

    // Peer 3 leaves -> closes pc and removes tile
    const carolPc = MockRTCPeerConnection.instances[1]
    await act(async () => {
      latestSocket!.trigger('user-left', { userId: '3', username: 'carol' })
    })
    expect(carolPc.closed).toBe(true)
    expect(screen.queryByTestId('remote-tile-3')).not.toBeInTheDocument()
  })

  it('toggles microphone and camera and cleans up tracks and peers on leave', async () => {
    const user = userEvent.setup()
    const { onLeave } = await renderMeeting()

    await act(async () => {
      latestSocket!.trigger('participants-list', [{ userId: '2', username: 'bob' }])
    })
    const bobPc = MockRTCPeerConnection.instances[0]

    await user.click(screen.getByRole('button', { name: /mute mic/i }))
    expect(micTrack.enabled).toBe(false)
    expect(screen.getByRole('button', { name: /unmute mic/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /turn camera off/i }))
    expect(camTrack.enabled).toBe(false)
    expect(screen.getByRole('button', { name: /turn camera on/i })).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /leave call/i }))
    expect(camTrack.stopCalls).toBeGreaterThanOrEqual(1)
    expect(micTrack.stopCalls).toBeGreaterThanOrEqual(1)
    expect(bobPc.closed).toBe(true)
    expect(latestSocket!.emitted).toContainEqual({ event: 'leave-room', args: ['room-1'] })
    expect(latestSocket!.disconnectCalls).toBeGreaterThanOrEqual(1)
    expect(onLeave).toHaveBeenCalledTimes(1)
  })

  it('handles getUserMedia permission denial gracefully', async () => {
    const deniedError = new Error('Permission denied')
    deniedError.name = 'NotAllowedError'
    getUserMediaMock.mockRejectedValueOnce(deniedError)

    await renderMeeting()

    expect(screen.getByRole('status')).toHaveTextContent(/permission denied/i)
    expect(screen.getByRole('button', { name: /mute mic|unmute mic/i })).toBeDisabled()
  })

  it('replaces video track across all peers on screen share and restores camera on native stop', async () => {
    const user = userEvent.setup()
    await renderMeeting()

    await act(async () => {
      latestSocket!.trigger('participants-list', [
        { userId: '2', username: 'bob' },
        { userId: '3', username: 'carol' },
      ])
    })

    const [bobPc, carolPc] = MockRTCPeerConnection.instances

    await user.click(screen.getByRole('button', { name: /screen share/i }))
    expect(getDisplayMediaMock).toHaveBeenCalledTimes(1)

    await waitFor(() => {
      expect(bobPc.senders.find((s) => s.track === screenTrack)).toBeTruthy()
      expect(carolPc.senders.find((s) => s.track === screenTrack)).toBeTruthy()
    })
    expect(screen.getByRole('button', { name: /stop sharing/i })).toBeInTheDocument()

    // Native browser "Stop sharing" action fires ended event on screen track
    await act(async () => {
      screenTrack.triggerEnded()
    })

    await waitFor(() => {
      expect(bobPc.senders.find((s) => s.track === camTrack)).toBeTruthy()
      expect(carolPc.senders.find((s) => s.track === camTrack)).toBeTruthy()
    })
    expect(screenTrack.stopCalls).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('button', { name: /screen share/i })).toBeInTheDocument()
  })

  it('draws on the collaborative whiteboard and cleans up active screen tracks on leave', async () => {
    const user = userEvent.setup()
    await renderMeeting()

    await user.click(screen.getByRole('button', { name: /screen share/i }))
    expect(screen.getByRole('button', { name: /stop sharing/i })).toBeInTheDocument()

    const canvas = screen.getByLabelText(/collaborative whiteboard/i)
    fireEvent.pointerDown(canvas, { clientX: 10, clientY: 10, pointerId: 1 })
    fireEvent.pointerMove(canvas, { clientX: 40, clientY: 40, pointerId: 1 })
    fireEvent.pointerUp(canvas, { pointerId: 1 })

    expect(latestSocket!.emitted.some((e) => e.event === 'whiteboard-op')).toBe(true)

    await user.click(screen.getByRole('button', { name: /leave call/i }))
    expect(screenTrack.stopCalls).toBeGreaterThanOrEqual(1)
  })

  it('prevents duplicate offers when already connected and calls restartIce on failure', async () => {
    await renderMeeting()

    await act(async () => {
      latestSocket!.trigger('participants-list', [{ userId: '2', username: 'bob' }])
    })
    const bobPc = MockRTCPeerConnection.instances[0]
    await act(async () => {
      latestSocket!.trigger('answer', {
        sourceId: '2',
        sdp: { type: 'answer', sdp: 'bob-answer' },
      })
    })
    bobPc.connectionState = 'connected'
    const offerCountBefore = latestSocket!.emitted.filter((e) => e.event === 'offer').length

    // Simulated reconnect delivering participants-list again must not duplicate offer
    await act(async () => {
      latestSocket!.trigger('participants-list', [{ userId: '2', username: 'bob' }])
    })
    expect(latestSocket!.emitted.filter((e) => e.event === 'offer')).toHaveLength(offerCountBefore)

    const restartSpy = vi.spyOn(bobPc, 'restartIce')
    act(() => {
      bobPc.iceConnectionState = 'failed'
      bobPc.connectionState = 'failed'
      bobPc.onconnectionstatechange?.()
    })
    expect(restartSpy).toHaveBeenCalled()
  })

  it('syncs remote mic/camera/screen state via data channel and handles screen-share denial', async () => {
    const user = userEvent.setup()
    await renderMeeting()

    await act(async () => {
      latestSocket!.trigger('participants-list', [{ userId: '2', username: 'bob' }])
    })
    const bobPc = MockRTCPeerConnection.instances[0]
    const channel = bobPc.createdDataChannels[0]
    expect(channel.label).toBe('relay-media-state')

    act(() => {
      bobPc.emitRemoteTrack(new MockMediaStreamTrack('video', 'bob-v'))
      channel.onmessage?.({
        data: JSON.stringify({
          type: 'media-state',
          micEnabled: false,
          cameraEnabled: false,
          isScreenSharing: false,
        }),
      })
    })

    expect(screen.getByTestId('remote-mic-2')).toHaveTextContent('Mic muted')
    expect(screen.getByTestId('remote-tile-2')).toHaveTextContent('Camera off')

    // Local mic/cam toggles broadcast updated state over data channel
    await user.click(screen.getByRole('button', { name: /mute mic/i }))
    expect(channel.sent.some((s) => s.includes('"micEnabled":false'))).toBe(true)

    // Screen share permission denial shows status message without breaking camera/mic
    const denied = new Error('Permission denied')
    denied.name = 'NotAllowedError'
    getDisplayMediaMock.mockRejectedValueOnce(denied)

    await user.click(screen.getByRole('button', { name: /screen share/i }))
    expect(screen.getByRole('status')).toHaveTextContent(/cancelled or denied/i)
    expect(camTrack.stopCalls).toBe(0)
  })

  it('attaches active screen track when a new peer joins mid-screen-share and supports audio-only fallback', async () => {
    const user = userEvent.setup()
    await renderMeeting()

    await user.click(screen.getByRole('button', { name: /screen share/i }))

    await act(async () => {
      latestSocket!.trigger('participants-list', [{ userId: '2', username: 'bob' }])
    })
    const bobPc = MockRTCPeerConnection.instances[0]
    expect(bobPc.senders.some((s) => s.track === screenTrack)).toBe(true)
  })

  it('falls back to audio-only when no camera is detected', async () => {
    const notFound = new Error('Requested device not found')
    notFound.name = 'NotFoundError'
    getUserMediaMock
      .mockRejectedValueOnce(notFound)
      .mockResolvedValueOnce(new MockMediaStream([micTrack]))

    await renderMeeting()

    expect(screen.getByRole('status')).toHaveTextContent(/no camera detected/i)
    expect(screen.getByRole('button', { name: /mute mic/i })).toBeEnabled()
    expect(screen.getByRole('button', { name: /turn camera/i })).toBeDisabled()
  })

  it('exposes aria-pressed on toggle buttons and announces participant joins/leaves in a polite live region', async () => {
    const user = userEvent.setup()
    await renderMeeting()

    const micBtn = screen.getByRole('button', { name: /mute microphone/i })
    const camBtn = screen.getByRole('button', { name: /turn camera off/i })
    const shareBtn = screen.getByRole('button', { name: /start screen share/i })

    expect(micBtn).toHaveAttribute('aria-pressed', 'true')
    expect(camBtn).toHaveAttribute('aria-pressed', 'true')
    expect(shareBtn).toHaveAttribute('aria-pressed', 'false')

    await user.click(micBtn)
    expect(screen.getByRole('button', { name: /unmute microphone/i })).toHaveAttribute('aria-pressed', 'false')

    await user.click(camBtn)
    expect(screen.getByRole('button', { name: /turn camera on/i })).toHaveAttribute('aria-pressed', 'false')

    await user.click(shareBtn)
    expect(screen.getByRole('button', { name: /stop sharing screen/i })).toHaveAttribute('aria-pressed', 'true')

    const liveRegion = screen.getByTestId('participant-live-region')
    expect(liveRegion).toHaveAttribute('aria-live', 'polite')
    expect(liveRegion).toHaveTextContent('')

    await act(async () => {
      latestSocket!.trigger('user-joined', { userId: '2', username: 'bob', role: 'attendee' })
    })
    expect(liveRegion).toHaveTextContent('bob joined the meeting.')

    await act(async () => {
      latestSocket!.trigger('user-left', { userId: '2', username: 'bob' })
    })
    expect(liveRegion).toHaveTextContent('bob left the meeting.')
  })

  it('shows Retry Connection on error state, retries without duplicating sockets/peers, and preserves cleanup', async () => {
    const user = userEvent.setup()
    const { onLeave } = await renderMeeting()
    const initialSocket = latestSocket!

    await act(async () => {
      initialSocket.trigger('participants-list', [{ userId: '2', username: 'bob', role: 'attendee' }])
      initialSocket.trigger('connect_error', new Error('Signaling server unreachable'))
    })

    expect(screen.getByTestId('connection-status')).toHaveTextContent('error')
    expect(screen.getByRole('alert')).toHaveTextContent('Signaling server unreachable')

    const retryBtn = screen.getByRole('button', { name: /retry connection/i })
    await user.click(retryBtn)

    // Existing socket is reused and no duplicate peer connection is created
    expect(latestSocket).toBe(initialSocket)
    expect(MockRTCPeerConnection.instances).toHaveLength(1)
    expect(screen.getByTestId('connection-status')).toHaveTextContent('connected')
    expect(screen.queryByRole('button', { name: /retry connection/i })).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /leave call/i }))
    expect(initialSocket.disconnectCalls).toBeGreaterThanOrEqual(1)
    expect(onLeave).toHaveBeenCalledTimes(1)
  })

  it('shows Retry Connection when automatic reconnection is exhausted via reconnect_failed', async () => {
    const user = userEvent.setup()
    await renderMeeting()
    const initialSocket = latestSocket!

    await act(async () => {
      initialSocket.connected = false
      initialSocket.trigger('disconnect', 'transport close')
    })
    expect(screen.getByTestId('connection-status')).toHaveTextContent('reconnecting')
    expect(screen.getByTestId('reconnecting-banner')).toHaveTextContent('Reconnecting to meeting...')

    await act(async () => {
      initialSocket.io.trigger('reconnect_failed')
    })
    expect(screen.getByTestId('connection-status')).toHaveTextContent('error')
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Unable to reconnect to signaling server. Please retry.',
    )

    await user.click(screen.getByRole('button', { name: /retry connection/i }))
    expect(latestSocket).toBe(initialSocket)
    expect(screen.getByTestId('connection-status')).toHaveTextContent('connected')
  })
})
