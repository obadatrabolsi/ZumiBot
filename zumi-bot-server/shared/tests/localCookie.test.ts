import { describe, expect, it } from 'vitest'
import { LOCAL_COOKIE, localCookieName, localCookieNames } from '@zumibot/shared/localCookie'

describe('localCookie', () => {
  it('names the cookie after the port, and keeps the old name', () => {
    expect(LOCAL_COOKIE).toBe('cb_local')
    expect(localCookieName(4442)).toBe('cb_local_4442')
  })

  it('lists the port name first, then the old one, for an origin with a port', () => {
    expect(localCookieNames('http://127.0.0.1:4442')).toEqual(['cb_local_4442', 'cb_local'])
  })

  it('lists only the old name when there is no origin yet or it has no port', () => {
    expect(localCookieNames('')).toEqual(['cb_local'])
    expect(localCookieNames('http://127.0.0.1')).toEqual(['cb_local'])
    expect(localCookieNames('not a url')).toEqual(['cb_local'])
  })
})
