import { act, renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import type { SignalingSocket } from '../lib/socket'
import { createMockCanvasContext, FakeSocket } from '../test/webrtcMocks'
import { useWhiteboard } from './useWhiteboard'

describe('useWhiteboard (Yjs incremental synchronization)', () => {
  function setupHook(socket: FakeSocket) {
    const ctx = createMockCanvasContext()
    const fakeCanvas = {
      getContext: () => ctx,
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 1200, height: 500 }),
    } as unknown as HTMLCanvasElement
    const canvasRef = { current: fakeCanvas }

    const hook = renderHook(() =>
      useWhiteboard({
        roomId: 'wb-room',
        socket: socket as unknown as SignalingSocket,
        canvasRef,
      }),
    )

    return { ...hook, ctx }
  }

  it('emits incremental Yjs delta updates for local mutations', () => {
    const socket = new FakeSocket()
    socket.connected = true
    const { result } = setupHook(socket)

    act(() => {
      result.current.addStrokeProgrammatic({
        points: [{ x: 10, y: 10 }, { x: 20, y: 20 }],
        colour: '#a3e635',
        size: 3,
        tool: 'pen',
      })
    })

    act(() => {
      result.current.addStrokeProgrammatic({
        points: [{ x: 30, y: 30 }, { x: 40, y: 40 }],
        colour: '#ffffff',
        size: 5,
        tool: 'pen',
      })
    })

    const wbOps = socket.emitted.filter((e) => e.event === 'whiteboard-op')
    expect(wbOps).toHaveLength(2)

    // Verify second update is an incremental delta that, when applied in order on a peer doc, yields both strokes
    const peerDoc = new Y.Doc()
    Y.applyUpdate(peerDoc, (wbOps[0].args[0] as { op: Uint8Array }).op)
    Y.applyUpdate(peerDoc, (wbOps[1].args[0] as { op: Uint8Array }).op)
    expect(peerDoc.getArray('strokes').length).toBe(2)

    // Verify applying only the second delta without the first does NOT contain stroke 0 (incremental, not full state)
    const deltaOnlyDoc = new Y.Doc()
    Y.applyUpdate(deltaOnlyDoc, (wbOps[1].args[0] as { op: Uint8Array }).op)
    expect(deltaOnlyDoc.getArray('strokes').length).toBe(0)
  })

  it('applies remote whiteboard-op and whiteboard-state without re-emitting (loop prevention)', () => {
    const socket = new FakeSocket()
    socket.connected = true
    const { result, ctx } = setupHook(socket)

    // Build initial state from another participant (late joiner scenario)
    const remoteDoc = new Y.Doc()
    remoteDoc.getArray('strokes').push([
      { points: [{ x: 5, y: 5 }, { x: 25, y: 25 }], colour: '#ff0000', size: 4, tool: 'pen' },
    ])
    const initialState = Y.encodeStateAsUpdate(remoteDoc)

    act(() => {
      socket.trigger('whiteboard-state', { roomId: 'wb-room', update: initialState.buffer })
    })

    expect(result.current.strokeCount).toBe(1)
    expect(socket.emitted.filter((e) => e.event === 'whiteboard-op')).toHaveLength(0)

    // Subsequent remote op
    let capturedDelta: Uint8Array | null = null
    remoteDoc.on('update', (u) => {
      capturedDelta = u
    })
    remoteDoc.getArray('strokes').push([
      { points: [{ x: 50, y: 50 }], colour: '#00ff00', size: 2, tool: 'pen' },
    ])

    act(() => {
      socket.trigger('whiteboard-op', { roomId: 'wb-room', op: capturedDelta! })
    })

    expect(result.current.strokeCount).toBe(2)
    expect(socket.emitted.filter((e) => e.event === 'whiteboard-op')).toHaveLength(0)
    expect((ctx.stroke as ReturnType<typeof import('vitest').vi.fn>)).toHaveBeenCalled()
  })

  it('clears board and cleans up listeners on unmount', () => {
    const socket = new FakeSocket()
    socket.connected = true
    const { result, unmount } = setupHook(socket)

    act(() => {
      result.current.addStrokeProgrammatic({
        points: [{ x: 1, y: 1 }],
        colour: '#a3e635',
        size: 3,
        tool: 'pen',
      })
    })
    expect(result.current.strokeCount).toBe(1)

    act(() => {
      result.current.clearBoard()
    })
    expect(result.current.strokeCount).toBe(0)

    const emittedCountBeforeUnmount = socket.emitted.length
    unmount()

    // Triggering remote op after unmount must not throw or emit
    const remoteDoc = new Y.Doc()
    remoteDoc.getArray('strokes').push([{ points: [{ x: 2, y: 2 }], colour: '#000', size: 2, tool: 'pen' }])
    socket.trigger('whiteboard-op', { roomId: 'wb-room', op: Y.encodeStateAsUpdate(remoteDoc) })
    expect(socket.emitted.length).toBe(emittedCountBeforeUnmount)
  })
})
