import React, { useState } from 'react'
import {
  BrowserRouter as Router,
  Link,
  Navigate,
  Route,
  Routes,
  useNavigate,
  useParams,
} from 'react-router-dom'
import Card from './components/Card'
import Login from './components/Login'
import { MeetingRoom } from './components/MeetingRoom'
import PrivateRoute from './components/PrivateRoute'
import Register from './components/Register'
import { MAX_ROOM_ID_LENGTH, validateRoomId } from './hooks/useSignalingSocket'
import { useAuthStore } from './store/authStore'

function AppShellNav() {
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated)
  const user = useAuthStore((state) => state.user)
  const logoutSession = useAuthStore((state) => state.logoutSession)
  const navigate = useNavigate()

  const handleLogout = async () => {
    await logoutSession()
    navigate('/login')
  }

  return (
    <header className="border-b border-gray-800 bg-gray-900/90 backdrop-blur-sm">
      <nav className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
        <Link to="/" className="text-2xl font-bold tracking-tight text-lime-500">
          RELAY
        </Link>
        <ul className="flex items-center gap-5 text-sm">
          {!isAuthenticated ? (
            <>
              <li>
                <Link to="/login" className="text-gray-200 hover:text-lime-400 transition">
                  Login
                </Link>
              </li>
              <li>
                <Link
                  to="/register"
                  className="rounded-md bg-lime-600 px-3 py-1.5 font-medium text-gray-950 hover:bg-lime-500 transition"
                >
                  Register
                </Link>
              </li>
            </>
          ) : (
            <>
              <li>
                <Link to="/" className="text-gray-200 hover:text-lime-400 transition">
                  Dashboard
                </Link>
              </li>
              {user && (
                <li className="text-gray-400">
                  {user.username} ({user.role})
                </li>
              )}
              <li>
                <button
                  type="button"
                  onClick={() => void handleLogout()}
                  className="rounded-md border border-gray-600 px-3 py-1.5 text-gray-200 hover:border-lime-400 hover:text-lime-400 transition"
                >
                  Logout
                </button>
              </li>
            </>
          )}
        </ul>
      </nav>
    </header>
  )
}

function Dashboard() {
  const user = useAuthStore((state) => state.user)
  const [roomInput, setRoomInput] = useState('')
  const [roomError, setRoomError] = useState<string | null>(null)
  const navigate = useNavigate()

  const createInstantRoom = () => {
    const generatedId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().slice(0, 8)
        : Math.random().toString(36).slice(2, 10)
    navigate(`/room/${generatedId}`)
  }

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault()
    const validation = validateRoomId(roomInput)
    if (!validation.valid) {
      setRoomError(validation.error)
      return
    }
    setRoomError(null)
    navigate(`/room/${encodeURIComponent(validation.roomId)}`)
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-12">
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-white">Welcome to RELAY</h1>
        <p className="mt-2 text-lavender-300">
          Signed in as <span className="font-medium text-white">{user?.username}</span> · Role:{' '}
          <span className="text-lime-400">{user?.role}</span>
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <Card title="Start a Meeting">
          <p className="mb-5 text-sm text-gray-300">
            Create an instant collaboration room with video, screen sharing, and shared whiteboard.
          </p>
          <button
            type="button"
            onClick={createInstantRoom}
            className="w-full rounded-lg bg-lime-600 px-5 py-2.5 font-medium text-gray-950 hover:bg-lime-500 transition"
          >
            Start Instant Meeting
          </button>
        </Card>

        <Card title="Join a Meeting">
          <form onSubmit={handleJoinRoom} className="space-y-3">
            <label htmlFor="join-room-id" className="block text-sm text-gray-300">
              Room ID
            </label>
            <input
              id="join-room-id"
              value={roomInput}
              onChange={(e) => {
                setRoomInput(e.target.value)
                if (roomError) setRoomError(null)
              }}
              aria-invalid={Boolean(roomError)}
              placeholder="e.g. standup-daily"
              className="w-full rounded-md border border-gray-600 bg-gray-700 px-3 py-2 text-white focus:border-lime-400 focus:outline-none"
            />
            {roomError && (
              <p role="alert" className="text-xs text-red-400">
                {roomError}
              </p>
            )}
            <button
              type="submit"
              className="w-full rounded-lg bg-gray-700 px-5 py-2.5 font-medium text-white hover:bg-gray-600 transition"
            >
              Join Room
            </button>
          </form>
        </Card>
      </div>
    </main>
  )
}

function MeetingRoomRoute() {
  const { roomId } = useParams<{ roomId: string }>()
  const user = useAuthStore((state) => state.user)
  const navigate = useNavigate()

  if (!roomId || !user) {
    return <Navigate to="/" replace />
  }

  const validation = validateRoomId(roomId)
  if (!validation.valid) {
    return (
      <main className="mx-auto max-w-2xl px-6 py-12">
        <Card title="Invalid Room ID">
          <p role="alert" className="mb-4 text-sm text-red-400">
            {validation.error}
          </p>
          <Link
            to="/"
            className="inline-block rounded-lg bg-lime-600 px-4 py-2 text-sm font-medium text-gray-950 hover:bg-lime-500 transition"
          >
            Back to Dashboard
          </Link>
        </Card>
      </main>
    )
  }

  return (
    <main className="mx-auto flex max-w-6xl justify-center px-6 py-8">
      <MeetingRoom
        roomId={validation.roomId}
        userId={user.userId}
        username={user.username}
        onLeave={() => navigate('/')}
      />
    </main>
  )
}

export function AppRoutes() {
  return (
    <div className="min-h-screen bg-gray-950 text-gray-100">
      <AppShellNav />
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route
          path="/"
          element={
            <PrivateRoute>
              <Dashboard />
            </PrivateRoute>
          }
        />
        <Route
          path="/room/:roomId"
          element={
            <PrivateRoute>
              <MeetingRoomRoute />
            </PrivateRoute>
          }
        />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  )
}

function App() {
  return (
    <Router>
      <AppRoutes />
    </Router>
  )
}

export default App
