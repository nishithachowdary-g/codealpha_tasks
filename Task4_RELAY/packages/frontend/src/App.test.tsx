import { render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AppRoutes } from './App'
import Card from './components/Card'
import { createTestJwt } from './test/jwtHelper'
import { useAuthStore } from './store/authStore'

vi.mock('./components/MeetingRoom', () => ({
  MeetingRoom: ({
    roomId,
    userId,
    username,
    onLeave,
  }: {
    roomId: string
    userId: string
    username: string
    onLeave: () => void
  }) => (
    <div data-testid="meeting-room">
      <span>Room: {roomId}</span>
      <span>
        User: {username} ({userId})
      </span>
      <button type="button" onClick={onLeave}>
        Leave call
      </button>
    </div>
  ),
}))

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

describe('App routing, auth flows, and form validation', () => {
  const futureExp = Math.floor(Date.now() / 1000) + 3600

  beforeEach(() => {
    localStorage.clear()
    useAuthStore.getState().logout()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('redirects unauthenticated users from protected routes to /login', () => {
    render(
      <MemoryRouter initialEntries={['/room/team-sync']}>
        <AppRoutes />
      </MemoryRouter>,
    )

    expect(screen.getByRole('heading', { name: /sign in/i })).toBeInTheDocument()
    expect(screen.queryByTestId('meeting-room')).not.toBeInTheDocument()
  })

  it('logs in, updates reactive auth state, navigates to dashboard, and opens a room', async () => {
    const user = userEvent.setup()
    const access = createTestJwt({ userId: '12', username: 'alice', role: 'attendee', exp: futureExp })
    const refresh = createTestJwt({ userId: '12', username: 'alice', role: 'attendee', exp: futureExp + 86400 })

    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(jsonResponse({ access, refresh }, 200)))

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AppRoutes />
      </MemoryRouter>,
    )

    await user.type(screen.getByLabelText(/username/i), 'alice')
    await user.type(screen.getByLabelText(/password/i), 'RelayPass#2026')
    await user.click(screen.getByRole('button', { name: /sign in/i }))

    expect(await screen.findByText(/welcome to relay/i)).toBeInTheDocument()
    expect(screen.getByText(/alice \(attendee\)/i)).toBeInTheDocument()

    await user.type(screen.getByLabelText(/room id/i), 'alpha-room')
    await user.click(screen.getByRole('button', { name: /join room/i }))

    expect(await screen.findByTestId('meeting-room')).toHaveTextContent('Room: alpha-room')
    expect(screen.getByTestId('meeting-room')).toHaveTextContent('User: alice (12)')
  })

  it('renders backend validation errors on login failure', async () => {
    const user = userEvent.setup()
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce(
        jsonResponse({ detail: 'No active account found with the given credentials' }, 401),
      ),
    )

    render(
      <MemoryRouter initialEntries={['/login']}>
        <AppRoutes />
      </MemoryRouter>,
    )

    await user.type(screen.getByLabelText(/username/i), 'wrong')
    await user.type(screen.getByLabelText(/password/i), 'badpass')
    await user.click(screen.getByRole('button', { name: /sign in/i }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'No active account found with the given credentials',
    )
  })

  it('validates mismatched passwords client-side and renders Django field errors on registration', async () => {
    const user = userEvent.setup()
    const fetchMock = vi.fn().mockResolvedValueOnce(
      jsonResponse(
        {
          username: ['A user with that username already exists'],
          password: ['This password is too common.'],
        },
        400,
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    render(
      <MemoryRouter initialEntries={['/register']}>
        <AppRoutes />
      </MemoryRouter>,
    )

    await user.type(screen.getByLabelText(/^username$/i), 'alice')
    await user.type(screen.getByLabelText(/^email$/i), 'alice@example.com')
    await user.type(screen.getByLabelText(/^password$/i), 'password123')
    await user.type(screen.getByLabelText(/confirm password/i), 'different123')
    await user.click(screen.getByRole('button', { name: /create account/i }))

    expect(fetchMock).not.toHaveBeenCalled()
    expect(screen.getByRole('alert')).toHaveTextContent('Passwords do not match')

    await user.clear(screen.getByLabelText(/confirm password/i))
    await user.type(screen.getByLabelText(/confirm password/i), 'password123')
    await user.click(screen.getByRole('button', { name: /create account/i }))

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/register/',
        expect.objectContaining({ method: 'POST' }),
      )
    })
    expect(await screen.findByRole('alert')).toHaveTextContent('Please fix the highlighted fields.')
    expect(screen.getByText('A user with that username already exists')).toBeInTheDocument()
    expect(screen.getByText('This password is too common.')).toBeInTheDocument()
  })

  it('logs out via nav button calling /api/logout/ and handles catch-all routes', async () => {
    const user = userEvent.setup()
    const access = createTestJwt({ userId: '3', username: 'dana', role: 'host', exp: futureExp })
    const refresh = createTestJwt({ userId: '3', username: 'dana', role: 'host', exp: futureExp + 3600 })
    const fetchMock = vi.fn().mockResolvedValueOnce(jsonResponse({ detail: 'Successfully logged out.' }, 200))
    vi.stubGlobal('fetch', fetchMock)

    useAuthStore.getState().setTokens(access, refresh)

    render(
      <MemoryRouter initialEntries={['/does-not-exist']}>
        <AppRoutes />
      </MemoryRouter>,
    )

    expect(screen.getByText(/welcome to relay/i)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /logout/i }))
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/logout/',
        expect.objectContaining({
          method: 'POST',
          headers: expect.objectContaining({
            Authorization: `Bearer ${access}`,
          }),
          body: JSON.stringify({ refresh }),
        }),
      )
    })
    expect(await screen.findByRole('heading', { name: /sign in/i })).toBeInTheDocument()
  })

  it('renders Card without undefined className artifact', () => {
    const { container } = render(
      <Card title="Demo">
        <span>Body</span>
      </Card>,
    )
    expect(container.firstChild).not.toHaveClass('undefined')
  })

  it('validates empty and excessively long room IDs on join and direct room routes', async () => {
    const user = userEvent.setup()
    const access = createTestJwt({ userId: '12', username: 'alice', role: 'attendee', exp: futureExp })
    const refresh = createTestJwt({ userId: '12', username: 'alice', role: 'attendee', exp: futureExp + 86400 })
    useAuthStore.getState().setTokens(access, refresh)

    render(
      <MemoryRouter initialEntries={['/']}>
        <AppRoutes />
      </MemoryRouter>,
    )

    // Empty / whitespace-only room ID
    await user.type(screen.getByLabelText(/room id/i), '   ')
    await user.click(screen.getByRole('button', { name: /join room/i }))
    expect(screen.getByRole('alert')).toHaveTextContent('Please enter a room ID.')
    expect(screen.queryByTestId('meeting-room')).not.toBeInTheDocument()

    // Over 128 characters
    const tooLongId = 'a'.repeat(129)
    await user.clear(screen.getByLabelText(/room id/i))
    await user.type(screen.getByLabelText(/room id/i), tooLongId)
    await user.click(screen.getByRole('button', { name: /join room/i }))
    expect(screen.getByRole('alert')).toHaveTextContent('Room ID must be 128 characters or fewer.')
    expect(screen.queryByTestId('meeting-room')).not.toBeInTheDocument()

    // Valid 128-character room ID succeeds
    const maxValidId = 'b'.repeat(128)
    await user.clear(screen.getByLabelText(/room id/i))
    await user.type(screen.getByLabelText(/room id/i), maxValidId)
    await user.click(screen.getByRole('button', { name: /join room/i }))
    expect(await screen.findByTestId('meeting-room')).toHaveTextContent(`Room: ${maxValidId}`)
  })

  it('rejects excessively long room IDs on direct /room/:roomId navigation', () => {
    const access = createTestJwt({ userId: '12', username: 'alice', role: 'attendee', exp: futureExp })
    const refresh = createTestJwt({ userId: '12', username: 'alice', role: 'attendee', exp: futureExp + 86400 })
    useAuthStore.getState().setTokens(access, refresh)

    render(
      <MemoryRouter initialEntries={[`/room/${'x'.repeat(129)}`]}>
        <AppRoutes />
      </MemoryRouter>,
    )

    expect(screen.getByRole('alert')).toHaveTextContent('Room ID must be 128 characters or fewer.')
    expect(screen.queryByTestId('meeting-room')).not.toBeInTheDocument()
  })
})
