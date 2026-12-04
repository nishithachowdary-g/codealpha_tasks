import { afterEach, describe, expect, it, vi } from 'vitest'
import { createTestJwt } from '../test/jwtHelper'
import { isTokenExpired, parseJwtClaims } from './jwt'

describe('JWT claim parsing', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('extracts userId, username, role, and exp from a valid JWT', () => {
    const token = createTestJwt({
      userId: '7',
      username: 'alice',
      role: 'host',
      exp: 1900000000,
    })

    expect(parseJwtClaims(token)).toEqual({
      userId: '7',
      username: 'alice',
      role: 'host',
      exp: 1900000000,
    })
  })

  it('coerces numeric userId to string and handles UTF-8 usernames', () => {
    const token = createTestJwt({
      userId: 42,
      username: 'josé',
      role: 'attendee',
    })

    expect(parseJwtClaims(token)).toEqual({
      userId: '42',
      username: 'josé',
      role: 'attendee',
      exp: undefined,
    })
  })

  it('returns null for malformed tokens or missing required claims', () => {
    expect(parseJwtClaims(null)).toBeNull()
    expect(parseJwtClaims('not-a-jwt')).toBeNull()
    expect(parseJwtClaims('a.!!!invalid-base64!!!.c')).toBeNull()
    expect(parseJwtClaims(createTestJwt({ userId: '1', username: 'alice' }))).toBeNull()
    expect(parseJwtClaims(createTestJwt({ username: 'alice', role: 'attendee' }))).toBeNull()
  })

  it('evaluates token expiration with skew', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-02T10:00:00Z'))
    const nowSec = Math.floor(Date.now() / 1000)

    const validToken = createTestJwt({
      userId: '1',
      username: 'alice',
      role: 'attendee',
      exp: nowSec + 120,
    })
    const almostExpiredToken = createTestJwt({
      userId: '1',
      username: 'alice',
      role: 'attendee',
      exp: nowSec + 5,
    })
    const expiredToken = createTestJwt({
      userId: '1',
      username: 'alice',
      role: 'attendee',
      exp: nowSec - 10,
    })

    expect(isTokenExpired(validToken)).toBe(false)
    expect(isTokenExpired(almostExpiredToken, 15)).toBe(true)
    expect(isTokenExpired(almostExpiredToken, 0)).toBe(false)
    expect(isTokenExpired(expiredToken, 0)).toBe(true)
  })
})
