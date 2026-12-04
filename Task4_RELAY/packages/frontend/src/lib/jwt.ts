export interface AuthUserClaims {
  userId: string
  username: string
  role: string
  exp?: number
}

function decodeBase64Url(segment: string): string {
  const normalized = segment.replace(/-/g, '+').replace(/_/g, '/')
  const padding = normalized.length % 4 === 0 ? '' : '='.repeat(4 - (normalized.length % 4))
  const binary = atob(normalized + padding)
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0))
  return new TextDecoder().decode(bytes)
}

export function parseJwtClaims(token: string | null | undefined): AuthUserClaims | null {
  if (!token || typeof token !== 'string') return null

  const parts = token.split('.')
  if (parts.length !== 3 || !parts[1]) return null

  try {
    const json = decodeBase64Url(parts[1])
    const payload = JSON.parse(json) as Record<string, unknown>

    const rawUserId = payload.userId
    const rawUsername = payload.username
    const rawRole = payload.role

    if (
      (typeof rawUserId !== 'string' && typeof rawUserId !== 'number') ||
      String(rawUserId).trim() === '' ||
      typeof rawUsername !== 'string' ||
      rawUsername.trim() === '' ||
      typeof rawRole !== 'string' ||
      rawRole.trim() === ''
    ) {
      return null
    }

    return {
      userId: String(rawUserId),
      username: rawUsername,
      role: rawRole,
      exp: typeof payload.exp === 'number' ? payload.exp : undefined,
    }
  } catch {
    return null
  }
}

export function isTokenExpired(
  token: string | null | undefined,
  skewSeconds = 15,
): boolean {
  const claims = parseJwtClaims(token)
  if (!claims) return true
  if (typeof claims.exp !== 'number') return false
  return claims.exp * 1000 <= Date.now() + skewSeconds * 1000
}
