import { describe, expect, it } from 'vitest'
import { buildsToDelete, holdAlso, holdFor, mustAskForUpdate, sumCounts, syncAllowed, toRestart } from '../src/main/hereGuard'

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

  it("never spends a page's yes on another server's replies", () => {
    const page = { kind: 'page' as const, id: 'a', n: 1 }
    expect(mustAskForUpdate(page, [{ id: 'a', busy: 1 }])).toBe(false)
    expect(mustAskForUpdate(page, [{ id: 'a', busy: 0 }])).toBe(false)
    expect(mustAskForUpdate(page, [{ id: 'a', busy: 2 }])).toBe(true) // one more started during the download
    // A's reply ended and one started on B: the total is the same, but B was never agreed to.
    expect(
      mustAskForUpdate(page, [
        { id: 'a', busy: 0 },
        { id: 'b', busy: 1 }
      ])
    ).toBe(true)
    expect(
      mustAskForUpdate({ kind: 'page', id: 'a', n: 2 }, [
        { id: 'a', busy: 1 },
        { id: 'b', busy: 1 }
      ])
    ).toBe(true)
    expect(
      mustAskForUpdate(page, [
        { id: 'a', busy: 1 },
        { id: 'b', busy: 0 }
      ])
    ).toBe(false)
  })

  it("keeps the total rule for the shell's own question, which named the sum", () => {
    const shell = { kind: 'shell' as const, n: 3 }
    const per = (a: number, b: number) => [
      { id: 'a', busy: a },
      { id: 'b', busy: b }
    ]
    expect(mustAskForUpdate(shell, per(1, 2))).toBe(false)
    expect(mustAskForUpdate(shell, per(3, 0))).toBe(false)
    expect(mustAskForUpdate(shell, per(2, 2))).toBe(true)
    expect(mustAskForUpdate({ kind: 'shell', n: 0 }, per(0, 0))).toBe(false)
    expect(mustAskForUpdate({ kind: 'shell', n: 0 }, per(0, 1))).toBe(true)
    expect(mustAskForUpdate({ kind: 'shell', n: 0 }, [])).toBe(false)
  })

  it('turns Sync off only for profiles with no default server', () => {
    expect(syncAllowed([])).toBe(true)
    expect(syncAllowed(['vps'])).toBe(true) // a VPS-only list keeps Sync
    expect(syncAllowed(['local', 'vps'])).toBe(true)
    expect(syncAllowed(['local', 'profile'])).toBe(true)
    expect(syncAllowed(['profile'])).toBe(false)
    expect(syncAllowed(['vps', 'profile'])).toBe(false)
  })
})
