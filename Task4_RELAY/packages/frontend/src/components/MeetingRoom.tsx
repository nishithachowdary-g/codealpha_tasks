import React, { useEffect, useRef, useState } from 'react'
import { useSignalingSocket } from '../hooks/useSignalingSocket'
import { useWebRTC, type RemotePeerState } from '../hooks/useWebRTC'
import { CANVAS_HEIGHT, CANVAS_WIDTH, useWhiteboard } from '../hooks/useWhiteboard'

export type MeetingRoomProps = {
  roomId: string
  userId: string
  username: string
  onLeave: () => void
}

function RemoteParticipantTile({ peer }: { peer: RemotePeerState }) {
  const videoRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.srcObject = peer.stream
    }
  }, [peer.stream])

  const hasLiveVideo =
    Boolean(peer.stream) &&
    (peer.cameraEnabled || peer.isScreenSharing) &&
    (typeof peer.stream?.getVideoTracks === 'function'
      ? peer.stream.getVideoTracks().some((t) => t.readyState !== 'ended')
      : peer.hasVideo)

  return (
    <div
      data-testid={`remote-tile-${peer.userId}`}
      className="flex flex-col gap-2 rounded-lg border border-gray-700 bg-gray-900 p-3"
    >
      <div className="relative aspect-video w-full overflow-hidden rounded-md bg-gray-950">
        <video
          ref={videoRef}
          autoPlay
          playsInline
          aria-label={`${peer.username} video`}
          className={`h-full w-full object-cover ${hasLiveVideo ? 'block' : 'hidden'}`}
        />
        {!hasLiveVideo && (
          <div className="flex h-full w-full items-center justify-center text-sm text-gray-400">
            {peer.connectionState === 'new' || peer.connectionState === 'connecting'
              ? 'Connecting video...'
              : 'Camera off'}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="font-medium text-white">
          {peer.username}
          {peer.isScreenSharing ? ' · Sharing screen' : ''}
        </span>
        <div className="flex items-center gap-2 text-xs">
          <span
            data-testid={`remote-mic-${peer.userId}`}
            className={`rounded px-2 py-0.5 ${
              peer.micEnabled ? 'bg-gray-800 text-gray-300' : 'bg-red-900/60 text-red-200'
            }`}
          >
            {peer.micEnabled ? 'Mic on' : 'Mic muted'}
          </span>
          <span
            data-testid={`remote-conn-${peer.userId}`}
            className="rounded bg-gray-800 px-2 py-0.5 text-gray-300"
          >
            {peer.connectionState}
          </span>
        </div>
      </div>
    </div>
  )
}

export const MeetingRoom: React.FC<MeetingRoomProps> = ({
  roomId,
  userId,
  username,
  onLeave,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const localVideoRef = useRef<HTMLVideoElement>(null)
  const prevPeersRef = useRef<Map<string, string>>(new Map())
  const [participantAnnouncement, setParticipantAnnouncement] = useState('')

  const {
    socket,
    connectionStatus,
    connectionError,
    connectAndJoin,
    retryConnection,
    leaveAndDisconnect,
  } = useSignalingSocket(roomId)

  const {
    localStream,
    screenStream,
    mediaReady,
    mediaError,
    screenShareError,
    isMicEnabled,
    isCameraEnabled,
    isScreenSharing,
    remotePeers,
    toggleMic,
    toggleCamera,
    toggleScreenShare,
    cleanupMediaAndPeers,
  } = useWebRTC({ roomId, userId, socket })

  const {
    ready: whiteboardReady,
    colour,
    size,
    tool,
    setColour,
    setSize,
    setTool,
    startDrawing,
    continueDrawing,
    finishDrawing,
    clearBoard,
    isDrawing,
  } = useWhiteboard({ roomId, socket, canvasRef })

  // Connect and emit join-room only after hooks have registered listeners and media init settles.
  useEffect(() => {
    if (!socket || !mediaReady) return
    return connectAndJoin()
  }, [socket, mediaReady, connectAndJoin])

  // Bind local preview video to camera or screen stream.
  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = isScreenSharing ? screenStream : localStream
    }
  }, [isScreenSharing, screenStream, localStream])

  // Announce participant join/leave transitions in the polite live region without repeating state-only updates.
  useEffect(() => {
    const prevPeers = prevPeersRef.current
    const currentMap = new Map(remotePeers.map((peer) => [peer.userId, peer.username]))

    const joined = remotePeers.filter((peer) => !prevPeers.has(peer.userId))
    const leftNames: string[] = []
    prevPeers.forEach((name, id) => {
      if (!currentMap.has(id)) {
        leftNames.push(name)
      }
    })

    if (joined.length > 0 || leftNames.length > 0) {
      const parts: string[] = []
      if (joined.length > 0) {
        parts.push(joined.map((peer) => `${peer.username} joined the meeting`).join('. '))
      }
      if (leftNames.length > 0) {
        parts.push(leftNames.map((name) => `${name} left the meeting`).join('. '))
      }
      setParticipantAnnouncement(`${parts.join('. ')}.`)
    }

    prevPeersRef.current = currentMap
  }, [remotePeers])

  const leaveMeeting = () => {
    cleanupMediaAndPeers()
    leaveAndDisconnect()
    onLeave()
  }

  const hasLocalVideo = isScreenSharing
    ? Boolean(screenStream)
    : Boolean(localStream && isCameraEnabled && localStream.getVideoTracks().length > 0)

  const statusBadgeColor =
    connectionStatus === 'connected'
      ? 'bg-lime-500/20 text-lime-300 border-lime-500/40'
      : connectionStatus === 'error'
        ? 'bg-red-500/20 text-red-300 border-red-500/40'
        : 'bg-gray-800 text-gray-300 border-gray-700'

  return (
    <div className="flex w-full max-w-6xl flex-col gap-5 rounded-xl border border-gray-800 bg-gray-950 p-4 sm:p-6">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl font-bold text-white">RELAY – Meeting</h2>
            <span
              data-testid="connection-status"
              className={`rounded-full border px-2.5 py-0.5 text-xs font-medium capitalize ${statusBadgeColor}`}
            >
              {connectionStatus}
            </span>
          </div>
          <p className="mt-1 text-sm text-gray-400">
            Room: <span className="font-mono text-gray-200">{roomId}</span> · Participants:{' '}
            {remotePeers.length + 1}
          </p>
        </div>

        <button
          type="button"
          onClick={leaveMeeting}
          className="rounded-lg bg-red-600 px-4 py-2 font-medium text-white hover:bg-red-500 transition"
        >
          Leave call
        </button>
      </div>

      {/* Polite live region for participant join/leave announcements */}
      <div
        aria-live="polite"
        aria-atomic="true"
        data-testid="participant-live-region"
        className="sr-only"
      >
        {participantAnnouncement}
      </div>

      {/* Errors & status alerts */}
      {(connectionError || connectionStatus === 'error' || connectionStatus === 'reconnecting' || mediaError || screenShareError) && (
        <div className="space-y-2">
          {connectionStatus === 'reconnecting' && (
            <div
              data-testid="reconnecting-banner"
              className="rounded-lg border border-amber-500/40 bg-amber-950/40 px-4 py-2.5 text-sm text-amber-200"
            >
              Reconnecting to meeting...
            </div>
          )}
          {(connectionError || connectionStatus === 'error') && (
            <div
              role="alert"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/40 bg-red-950/40 px-4 py-2.5 text-sm text-red-200"
            >
              <span>{connectionError ?? 'Connection to signaling server failed.'}</span>
              {connectionStatus === 'error' && (
                <button
                  type="button"
                  onClick={() => void retryConnection()}
                  className="rounded-md bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-500 transition"
                >
                  Retry Connection
                </button>
              )}
            </div>
          )}
          {mediaError && (
            <div
              role="status"
              className="rounded-lg border border-amber-500/40 bg-amber-950/40 px-4 py-2.5 text-sm text-amber-200"
            >
              {mediaError}
            </div>
          )}
          {screenShareError && (
            <div
              role="status"
              className="rounded-lg border border-amber-500/40 bg-amber-950/40 px-4 py-2.5 text-sm text-amber-200"
            >
              {screenShareError}
            </div>
          )}
        </div>
      )}

      {/* Video grid: local tile + remote participant tiles */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <div
          data-testid="local-video-tile"
          className="flex flex-col gap-2 rounded-lg border-2 border-lime-500/70 bg-gray-900 p-3"
        >
          <div className="relative aspect-video w-full overflow-hidden rounded-md bg-gray-950">
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              aria-label="Local video"
              className={`h-full w-full object-cover ${hasLocalVideo ? 'block' : 'hidden'}`}
            />
            {!hasLocalVideo && (
              <div className="flex h-full w-full items-center justify-center text-sm text-gray-400">
                Camera off
              </div>
            )}
          </div>
          <div className="flex items-center justify-between text-sm">
            <span className="font-medium text-white">
              {username} (You){isScreenSharing ? ' · Sharing screen' : ''}
            </span>
            <span className="text-xs text-gray-400">
              {isMicEnabled ? 'Mic on' : 'Mic muted'}
            </span>
          </div>
        </div>

        {remotePeers.map((peer) => (
          <RemoteParticipantTile key={peer.userId} peer={peer} />
        ))}
      </div>

      {/* Media & Screen Share Controls */}
      <div className="flex flex-wrap items-center gap-3 rounded-lg border border-gray-800 bg-gray-900/60 p-3">
        <button
          type="button"
          onClick={toggleMic}
          disabled={!localStream || localStream.getAudioTracks().length === 0}
          aria-pressed={isMicEnabled}
          aria-label={isMicEnabled ? 'Mute microphone' : 'Unmute microphone'}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50 ${
            isMicEnabled
              ? 'bg-gray-700 text-white hover:bg-gray-600'
              : 'bg-red-600/80 text-white hover:bg-red-500'
          }`}
        >
          {isMicEnabled ? 'Mute Mic' : 'Unmute Mic'}
        </button>

        <button
          type="button"
          onClick={toggleCamera}
          disabled={!localStream || localStream.getVideoTracks().length === 0}
          aria-pressed={isCameraEnabled}
          aria-label={isCameraEnabled ? 'Turn camera off' : 'Turn camera on'}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition disabled:opacity-50 ${
            isCameraEnabled
              ? 'bg-gray-700 text-white hover:bg-gray-600'
              : 'bg-red-600/80 text-white hover:bg-red-500'
          }`}
        >
          {isCameraEnabled ? 'Turn Camera Off' : 'Turn Camera On'}
        </button>

        <button
          type="button"
          onClick={() => void toggleScreenShare()}
          aria-pressed={isScreenSharing}
          aria-label={isScreenSharing ? 'Stop sharing screen' : 'Start screen share'}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
            isScreenSharing
              ? 'bg-amber-500 text-gray-950 hover:bg-amber-400'
              : 'bg-lime-600 text-gray-950 hover:bg-lime-500'
          }`}
        >
          {isScreenSharing ? 'Stop Sharing' : 'Screen Share'}
        </button>
      </div>

      {/* Whiteboard toolbar */}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => setTool('pen')}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
            tool === 'pen' ? 'bg-lime-600 text-gray-950' : 'bg-gray-700 text-white hover:bg-gray-600'
          }`}
        >
          Pen
        </button>

        <button
          type="button"
          onClick={() => setTool('eraser')}
          className={`rounded-lg px-4 py-2 text-sm font-medium transition ${
            tool === 'eraser' ? 'bg-lime-600 text-gray-950' : 'bg-gray-700 text-white hover:bg-gray-600'
          }`}
        >
          Eraser
        </button>

        <label className="flex items-center gap-2 text-sm text-white">
          Colour
          <input
            type="color"
            value={colour}
            onChange={(event) => setColour(event.target.value)}
            className="h-8 w-8 rounded border border-gray-600 bg-transparent"
            disabled={tool === 'eraser'}
          />
        </label>

        <label className="flex items-center gap-2 text-sm text-white">
          Stroke size
          <input
            type="range"
            min="1"
            max="20"
            value={size}
            onChange={(event) => setSize(Number(event.target.value))}
          />
          <span>{size}px</span>
        </label>

        <button
          type="button"
          onClick={clearBoard}
          disabled={!whiteboardReady}
          className="rounded-lg bg-gray-700 px-4 py-2 text-sm font-medium text-white hover:bg-gray-600 transition disabled:opacity-50"
        >
          Clear board
        </button>
      </div>

      {/* Collaborative whiteboard */}
      <div className="w-full overflow-hidden rounded-lg border border-gray-700 bg-white">
        <canvas
          ref={canvasRef}
          aria-label="Collaborative whiteboard"
          width={CANVAS_WIDTH}
          height={CANVAS_HEIGHT}
          onPointerDown={startDrawing}
          onPointerMove={continueDrawing}
          onPointerUp={finishDrawing}
          onPointerCancel={finishDrawing}
          onPointerLeave={(event) => {
            if (
              isDrawing() &&
              typeof event.currentTarget.hasPointerCapture === 'function' &&
              !event.currentTarget.hasPointerCapture(event.pointerId)
            ) {
              finishDrawing()
            }
          }}
          style={{
            width: '100%',
            height: 'auto',
            aspectRatio: '12 / 5',
            touchAction: 'none',
            cursor: tool === 'eraser' ? 'cell' : 'crosshair',
          }}
        />
      </div>

      <p className="text-xs text-gray-400">
        Signed in as {username} · User ID: {userId}
      </p>
    </div>
  )
}
