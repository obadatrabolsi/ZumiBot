import { describe, expect, it } from 'vitest'
import { mustAskToStop } from '../src/main/desktopUpdateLogic'
import { buildsToDelete, consentedBy, holdAlso, holdFor, sumCounts, toRestart } from '../src/main/hereGuard'

describe('hereGuard', () => {
  it('sums the counts of every server on this computer', () => {
    expect(
      sumCounts([
        { busy: 2, processes: 0 },
        { busy: 1, processes: 3 }
      ])
    ).toEqual({ busy: 3, processes: 3 })
    expect(sumCounts([])).toEqual({ busy: 0, processes: 0 })
  })

  it('brings back after an update exactly the held servers still listed and not running', () => {
    expect(toRestart(holdFor(['a', 'b']), ['a'], ['a', 'b', 'c'])).toEqual(['b'])
    expect(toRestart(holdFor(['a', 'b']), [], ['a'])).toEqual(['a']) // b left the list meanwhile
    expect(toRestart(null, [], ['a'])).toEqual([])
    expect(toRestart(holdFor([]), [], ['a'])).toEqual([])
  })

  it('notes a server asked for under the hold once', () => {
    const h = holdAlso(holdAlso(holdFor(['a']), 'b'), 'b')
    expect(h.start).toEqual(['a', 'b'])
    expect(toRestart(h, [], ['a', 'b'])).toEqual(['a', 'b'])
    expect(holdFor(['a', 'a']).start).toEqual(['a'])
  })

  it('deletes a profile builds folder, never the default one', () => {
    expect(buildsToDelete({ id: 'p', label: 'W', kind: 'profile', port: 4442, claudeDir: '/x' }, '/ud/server-updates-k')).toBe(
      '/ud/server-updates-k'
    )
    expect(buildsToDelete({ id: 'l', label: 'This PC', kind: 'local', port: 4441 }, '/ud/server-updates')).toBeNull()
    expect(buildsToDelete({ id: 'p', label: 'W', kind: 'profile', port: 4442, claudeDir: '/x' }, null)).toBeNull()
  })

  it("never counts a page's yes for another server's replies", () => {
    // A page on this computer asked about its own server's replies only.
    expect(consentedBy('page', 1, 3)).toBe(1)
    expect(consentedBy('page', null, 3)).toBe(0)
    // The shell's own question named the sum.
    expect(consentedBy('shell', 1, 3)).toBe(3)
    const total = sumCounts([
      { busy: 1, processes: 0 },
      { busy: 2, processes: 0 }
    ]).busy
    expect(mustAskToStop({ busy: total, consented: consentedBy('page', 1, total) })).toBe(true)
    expect(mustAskToStop({ busy: total, consented: consentedBy('shell', 1, total) })).toBe(false)
  })
})
