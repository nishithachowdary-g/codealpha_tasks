import type React from 'react'
import { useCallback, useEffect, useRef, useState } from 'react'
import * as Y from 'yjs'
import type { SignalingSocket } from '../lib/socket'

export const CANVAS_WIDTH = 1200
export const CANVAS_HEIGHT = 500
export const LOCAL_ORIGIN = 'local'
export const REMOTE_ORIGIN = 'remote'

export type Point = {
  x: number
  y: number
}

export type Stroke = {
  points: Point[]
  colour: string
  size: number
  tool: 'pen' | 'eraser'
}

export function toUint8Array(value: unknown): Uint8Array | null {
  if (value instanceof Uint8Array) return value
  if (value instanceof ArrayBuffer) return new Uint8Array(value)
  if (ArrayBuffer.isView(value)) {
    return new Uint8Array(value.buffer, value.byteOffset, value.byteLength)
  }
  if (Array.isArray(value) && value.every((n) => typeof n === 'number')) {
    return new Uint8Array(value)
  }
  return null
}

function drawSingleStroke(ctx: CanvasRenderingContext2D, stroke: Stroke): void {
  if (!stroke.points || stroke.points.length === 0) return

  ctx.save()
  ctx.lineWidth = stroke.size
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (stroke.tool === 'eraser') {
    ctx.globalCompositeOperation = 'destination-out'
  } else {
    ctx.globalCompositeOperation = 'source-over'
    ctx.strokeStyle = stroke.colour
  }

  ctx.beginPath()
  ctx.moveTo(stroke.points[0].x, stroke.points[0].y)

  if (stroke.points.length === 1) {
    ctx.lineTo(stroke.points[0].x + 0.1, stroke.points[0].y + 0.1)
  } else {
    for (let i = 1; i < stroke.points.length; i += 1) {
      ctx.lineTo(stroke.points[i].x, stroke.points[i].y)
    }
  }

  ctx.stroke()
  ctx.restore()
}

export function renderStrokes(ctx: CanvasRenderingContext2D, strokes: Stroke[]): void {
  ctx.clearRect(0, 0, CANVAS_WIDTH, CANVAS_HEIGHT)
  for (const stroke of strokes) {
    drawSingleStroke(ctx, stroke)
  }
}

export interface UseWhiteboardOptions {
  roomId: string
  socket: SignalingSocket | null
  canvasRef: React.RefObject<HTMLCanvasElement | null>
}

export interface UseWhiteboardResult {
  ready: boolean
  strokeCount: number
  colour: string
  size: number
  tool: 'pen' | 'eraser'
  setColour: (colour: string) => void
  setSize: (size: number) => void
  setTool: (tool: 'pen' | 'eraser') => void
  startDrawing: (event: React.PointerEvent<HTMLCanvasElement>) => void
  continueDrawing: (event: React.PointerEvent<HTMLCanvasElement>) => void
  finishDrawing: () => void
  clearBoard: () => void
  addStrokeProgrammatic: (stroke: Stroke) => void
  isDrawing: () => boolean
}

export function useWhiteboard({
  roomId,
  socket,
  canvasRef,
}: UseWhiteboardOptions): UseWhiteboardResult {
  const ydocRef = useRef<Y.Doc | null>(null)
  const strokesRef = useRef<Y.Array<Stroke> | null>(null)
  const socketRef = useRef<SignalingSocket | null>(null)
  const activeStrokeRef = useRef<Point[]>([])
  const drawingRef = useRef(false)

  const [ready, setReady] = useState(false)
  const [strokeCount, setStrokeCount] = useState(0)
  const [colour, setColour] = useState('#a3e635')
  const [size, setSize] = useState(3)
  const [tool, setTool] = useState<'pen' | 'eraser'>('pen')

  useEffect(() => {
    socketRef.current = socket
  }, [socket])

  const redraw = useCallback(() => {
    const canvas = canvasRef.current
    const strokes = strokesRef.current
    if (!canvas || !strokes) return

    const ctx = canvas.getContext('2d')
    if (!ctx) return

    renderStrokes(ctx, strokes.toArray())
  }, [canvasRef])

  // Create room Y.Doc and incremental update listener.
  useEffect(() => {
    const doc = new Y.Doc()
    const strokes = doc.getArray<Stroke>('strokes')

    ydocRef.current = doc
    strokesRef.current = strokes

    const handleStrokesChange = () => {
      setStrokeCount(strokes.length)
      redraw()
    }

    const handleDocUpdate = (update: Uint8Array, origin: unknown) => {
      if (origin === REMOTE_ORIGIN) return
      const activeSocket = socketRef.current
      if (activeSocket && activeSocket.connected) {
        activeSocket.emit('whiteboard-op', { roomId, op: update })
      }
    }

    strokes.observeDeep(handleStrokesChange)
    doc.on('update', handleDocUpdate)
    setReady(true)
    setStrokeCount(0)

    return () => {
      strokes.unobserveDeep(handleStrokesChange)
      doc.off('update', handleDocUpdate)
      doc.destroy()
      ydocRef.current = null
      strokesRef.current = null
      setReady(false)
    }
  }, [roomId, redraw])

  // Bind Socket.IO whiteboard-state and whiteboard-op handlers.
  useEffect(() => {
    if (!socket) return

    const applyRemoteUpdate = (raw: unknown) => {
      const doc = ydocRef.current
      if (!doc) return
      const update = toUint8Array(raw)
      if (!update || update.byteLength === 0) return

      try {
        Y.applyUpdate(doc, update, REMOTE_ORIGIN)
      } catch (err) {
        console.error('Invalid whiteboard Yjs update:', err)
      }
    }

    const handleState = (data: { roomId?: string; update?: unknown }) => {
      if (data?.roomId && data.roomId !== roomId) return
      applyRemoteUpdate(data?.update)
    }

    const handleOperation = (data: { roomId?: string; op?: unknown }) => {
      if (data?.roomId && data.roomId !== roomId) return
      applyRemoteUpdate(data?.op)
    }

    socket.on('whiteboard-state', handleState)
    socket.on('whiteboard-op', handleOperation)

    return () => {
      socket.off('whiteboard-state', handleState)
      socket.off('whiteboard-op', handleOperation)
    }
  }, [socket, roomId])

  useEffect(() => {
    if (ready) redraw()
  }, [ready, redraw])

  const getCanvasPoint = (event: React.PointerEvent<HTMLCanvasElement>): Point => {
    const canvas = event.currentTarget
    const rect = canvas.getBoundingClientRect()
    const width = rect.width || CANVAS_WIDTH
    const height = rect.height || CANVAS_HEIGHT

    return {
      x: ((event.clientX - rect.left) / width) * CANVAS_WIDTH,
      y: ((event.clientY - rect.top) / height) * CANVAS_HEIGHT,
    }
  }

  const startDrawing = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!ready) return
    drawingRef.current = true
    activeStrokeRef.current = [getCanvasPoint(event)]
    if (typeof event.currentTarget.setPointerCapture === 'function') {
      event.currentTarget.setPointerCapture(event.pointerId)
    }
  }

  const continueDrawing = (event: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return
    activeStrokeRef.current.push(getCanvasPoint(event))

    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (!ctx) return

    redraw()
    drawSingleStroke(ctx, {
      points: activeStrokeRef.current,
      colour,
      size,
      tool,
    })
  }

  const addStrokeProgrammatic = useCallback((newStroke: Stroke) => {
    const doc = ydocRef.current
    const strokes = strokesRef.current
    if (!doc || !strokes) return
    doc.transact(() => {
      strokes.push([newStroke])
    }, LOCAL_ORIGIN)
  }, [])

  const finishDrawing = () => {
    if (!drawingRef.current) return
    drawingRef.current = false

    const points = activeStrokeRef.current
    activeStrokeRef.current = []
    if (points.length === 0) return

    addStrokeProgrammatic({ points, colour, size, tool })
  }

  const clearBoard = useCallback(() => {
    const doc = ydocRef.current
    const strokes = strokesRef.current
    if (!doc || !strokes || strokes.length === 0) return

    doc.transact(() => {
      strokes.delete(0, strokes.length)
    }, LOCAL_ORIGIN)
  }, [])

  const isDrawing = () => drawingRef.current

  return {
    ready,
    strokeCount,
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
    addStrokeProgrammatic,
    isDrawing,
  }
}
