export type FieldErrors = Record<string, string[]>

export interface LoginPayload {
  username: string
  password: string
}

export interface TokenPairResponse {
  access: string
  refresh: string
}

export interface RegisterPayload {
  username: string
  email: string
  password1: string
  password2: string
}

export interface RegisterResponse extends TokenPairResponse {
  user: {
    id: number
    username: string
    email: string
    role: string
  }
}

export interface RefreshResponse {
  access: string
  refresh?: string
}

export class ApiError extends Error {
  status: number
  fieldErrors: FieldErrors

  constructor(message: string, status: number, fieldErrors: FieldErrors = {}) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

export function parseApiError(
  payload: unknown,
  fallbackMessage: string,
): { message: string; fieldErrors: FieldErrors } {
  const fieldErrors: FieldErrors = {}

  if (!payload || typeof payload !== 'object') {
    return { message: fallbackMessage, fieldErrors }
  }

  const record = payload as Record<string, unknown>

  if (typeof record.detail === 'string' && record.detail.trim()) {
    return { message: record.detail, fieldErrors }
  }

  const messages: string[] = []
  for (const [key, value] of Object.entries(record)) {
    if (Array.isArray(value)) {
      const items = value
        .map((item) => (typeof item === 'string' ? item : String(item)))
        .filter(Boolean)
      if (items.length > 0) {
        fieldErrors[key] = items
        messages.push(...items)
      }
    } else if (typeof value === 'string' && value.trim()) {
      fieldErrors[key] = [value]
      messages.push(value)
    }
  }

  return {
    message: messages[0] || fallbackMessage,
    fieldErrors,
  }
}

async function readJsonSafe(response: Response): Promise<unknown> {
  const text = await response.text()
  if (!text) return null
  try {
    return JSON.parse(text) as unknown
  } catch {
    return null
  }
}

async function postJson<TResponse>(
  url: string,
  body: unknown,
  fallbackError: string,
): Promise<TResponse> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })

  const data = await readJsonSafe(response)
  if (!response.ok) {
    const parsed = parseApiError(data, fallbackError)
    throw new ApiError(parsed.message, response.status, parsed.fieldErrors)
  }

  return data as TResponse
}

export function getApiBaseUrl(): string {
  const configured = import.meta.env?.VITE_API_URL
  if (typeof configured === 'string' && configured.trim()) {
    return configured.trim().replace(/\/+$/, '')
  }
  return ''
}

export function buildApiUrl(path: string): string {
  const base = getApiBaseUrl()
  if (!base) return path
  return `${base}${path.startsWith('/') ? path : `/${path}`}`
}

export function loginRequest(payload: LoginPayload): Promise<TokenPairResponse> {
  return postJson<TokenPairResponse>(buildApiUrl('/api/token/'), payload, 'Invalid credentials')
}

export function registerRequest(payload: RegisterPayload): Promise<RegisterResponse> {
  return postJson<RegisterResponse>(buildApiUrl('/api/register/'), payload, 'Registration failed')
}

export function refreshTokenRequest(refresh: string): Promise<RefreshResponse> {
  return postJson<RefreshResponse>(
    buildApiUrl('/api/token/refresh/'),
    { refresh },
    'Session refresh failed',
  )
}

export async function logoutRequest(accessToken: string, refresh: string): Promise<void> {
  const response = await fetch(buildApiUrl('/api/logout/'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ refresh }),
  })

  if (!response.ok) {
    const data = await readJsonSafe(response)
    const parsed = parseApiError(data, 'Logout failed')
    throw new ApiError(parsed.message, response.status, parsed.fieldErrors)
  }
}

export interface AuthSessionAdapter {
  ensureValidAccessToken: () => Promise<string | null>
  refreshSession: () => Promise<string | null>
  hasRefreshToken: () => boolean
  logout: (reason?: string) => void
}

let sessionAdapter: AuthSessionAdapter | null = null

export function setAuthSessionAdapter(adapter: AuthSessionAdapter): void {
  sessionAdapter = adapter
}

export async function authorizedFetch(
  input: RequestInfo | URL,
  init: RequestInit = {},
): Promise<Response> {
  const adapter = sessionAdapter
  const headers = new Headers(init.headers)
  const token = adapter ? await adapter.ensureValidAccessToken() : null

  if (token) {
    headers.set('Authorization', `Bearer ${token}`)
  }

  const response = await fetch(input, { ...init, headers })

  if (response.status === 401 && adapter && adapter.hasRefreshToken()) {
    const refreshedAccess = await adapter.refreshSession()
    if (!refreshedAccess) {
      return response
    }

    const retryHeaders = new Headers(init.headers)
    retryHeaders.set('Authorization', `Bearer ${refreshedAccess}`)
    const retryResponse = await fetch(input, { ...init, headers: retryHeaders })

    if (retryResponse.status === 401) {
      adapter.logout('Your session has expired. Please sign in again.')
    }
    return retryResponse
  }

  return response
}
