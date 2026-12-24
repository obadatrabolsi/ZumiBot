import { describe, expect, it, vi } from 'vitest'
import type { ChatMeta, ChatWorktree } from '@zumibot/shared/types'
import { BACKFILL_CONCURRENCY, FLUSH_BATCH, RepoStamper, type RepoStamperDeps } from '../../../src/core/projects/repoStamper'

const chat = (id: string, extra: Partial<ChatMeta> = {}): ChatMeta =>
  ({ id, agentName: 'dev', sessionId: null, cwd: `/r/${id}`, title: '', createdAt: 1, updatedAt: 1, inFlight: false, ...extra }) as ChatMeta

// An in-memory store with patchManyInPlace's contract: one write per call, the patch keeps updatedAt, a null patch skips the chat.
function fakes(chats: ChatMeta[], repoOf: RepoStamperDeps['repoOf']) {
  const byId = new Map(chats.map((c) => [c.id, c]))
  const pushed: ChatMeta[] = []
  const log = vi.fn()
  const writes: string[][] = []
  const deps: RepoStamperDeps = {
    list: async () => [...byId.values()],
    patchManyInPlace: async (patches) => {
      const saved: ChatMeta[] = []
      for (const [id, fn] of patches) {
        const cur = byId.get(id)
        const patch = cur ? fn(cur) : null
        if (!cur || !patch) continue
        const next = { ...cur, ...patch, updatedAt: cur.updatedAt }
        byId.set(id, next)
        saved.push(next)
      }
      writes.push([...patches.keys()])
      return saved
    },
    repoOf,
    push: (m) => pushed.push(m),
    log
  }
  return { deps, byId, pushed, log, writes }
}

const settle = () => new Promise((r) => setTimeout(r, 0))

describe('RepoStamper', () => {
  it('fills repo on chats without it, keeps updatedAt, and pushes each filled chat', async () => {
    const f = fakes([chat('a'), chat('b')], async (dir) => `key:${dir}`)
    await new RepoStamper(f.deps).start()
    expect(f.byId.get('a')).toMatchObject({ repo: 'key:/r/a', updatedAt: 1 })
    expect(f.byId.get('b')?.repo).toBe('key:/r/b')
    expect(f.pushed.map((m) => m.id).sort()).toEqual(['a', 'b'])
  })

  it('leaves chats that already have repo alone, "" included', async () => {
    const repoOf = vi.fn(async () => 'k')
    const f = fakes([chat('a', { repo: '' }), chat('b', { repo: 'x' })], repoOf)
    await new RepoStamper(f.deps).start()
    expect(repoOf).not.toHaveBeenCalled()
    expect(f.pushed).toEqual([])
  })

  it('a null answer leaves the field absent and pushes nothing', async () => {
    const f = fakes([chat('a')], async () => null)
    await new RepoStamper(f.deps).start()
    expect('repo' in f.byId.get('a')!).toBe(false)
    expect(f.pushed).toEqual([])
  })

  it('a throwing lookup is logged by chat id and leaves the field absent', async () => {
    const f = fakes([chat('a')], async () => {
      throw new Error('boom /secret/path')
    })
    await new RepoStamper(f.deps).start()
    expect('repo' in f.byId.get('a')!).toBe(false)
    expect(f.log).toHaveBeenCalledTimes(1)
    expect(String(f.log.mock.calls[0]![0])).toContain('a')
  })

  it(`runs at most ${BACKFILL_CONCURRENCY} lookups at once`, async () => {
    let now = 0
    let peak = 0
    const f = fakes(
      Array.from({ length: 10 }, (_, i) => chat(`c${i}`)),
      async () => {
        peak = Math.max(peak, ++now)
        await new Promise((r) => setTimeout(r, 5))
        now--
        return 'k'
      }
    )
    await new RepoStamper(f.deps).start()
    expect(peak).toBe(BACKFILL_CONCURRENCY)
    expect([...f.byId.values()].every((c) => c.repo === 'k')).toBe(true)
  })

  it(`writes the backfill in batches of ${FLUSH_BATCH}, not once per chat`, async () => {
    const n = FLUSH_BATCH * 2 + 50
    const f = fakes(
      Array.from({ length: n }, (_, i) => chat(`c${i}`)),
      async () => 'k'
    )
    await new RepoStamper(f.deps).start()
    expect([...f.byId.values()].every((c) => c.repo === 'k')).toBe(true)
    expect(f.writes.length).toBeLessThanOrEqual(3)
    expect(f.writes.flat().length).toBe(n)
    expect(f.pushed).toHaveLength(n)
  })

  it('a new chat noted alone is written as soon as its lookup ends', async () => {
    const f = fakes([chat('a')], async () => 'k')
    const s = new RepoStamper(f.deps)
    s.note(f.byId.get('a')!)
    await settle()
    await settle()
    expect(f.byId.get('a')?.repo).toBe('k')
    expect(f.pushed.map((m) => m.id)).toEqual(['a'])
  })

  it('a removed worktree is looked up in its source', async () => {
    const repoOf = vi.fn(async () => 'k')
    const worktree = { root: '/r/w-x', source: '/r/w', folder: '/r/w', branch: 'b', links: [], removed: true } as ChatWorktree
    const f = fakes([chat('a', { cwd: '/r/w-x', worktree })], repoOf)
    await new RepoStamper(f.deps).start()
    expect(repoOf).toHaveBeenCalledWith('/r/w')
    expect(f.byId.get('a')?.repo).toBe('k')
  })

  it('note() stamps a new chat once; a chat stamped meanwhile is not overwritten', async () => {
    let release: () => void = () => {}
    const repoOf = vi.fn(() => new Promise<string>((r) => (release = () => r('late'))))
    const f = fakes([chat('a')], repoOf)
    const s = new RepoStamper(f.deps)
    s.note(f.byId.get('a')!)
    s.note(f.byId.get('a')!) // the same chat twice: one lookup
    await settle()
    f.byId.set('a', { ...f.byId.get('a')!, repo: 'set-by-create' })
    release()
    await settle()
    await settle()
    expect(repoOf).toHaveBeenCalledTimes(1)
    expect(f.byId.get('a')?.repo).toBe('set-by-create')
    expect(f.pushed).toEqual([])
    s.note(chat('b', { repo: 'x' })) // already stamped: nothing to do
    expect(repoOf).toHaveBeenCalledTimes(1)
  })

  it('stop() drops queued work and patches nothing after', async () => {
    const pending: (() => void)[] = []
    const f = fakes(
      Array.from({ length: 6 }, (_, i) => chat(`c${i}`)),
      () => new Promise<string>((r) => pending.push(() => r('k')))
    )
    const s = new RepoStamper(f.deps)
    const done = s.start()
    await settle()
    s.stop()
    pending.splice(0).forEach((go) => go())
    await done
    expect([...f.byId.values()].some((c) => c.repo !== undefined)).toBe(false)
    expect(f.pushed).toEqual([])
  })

  it('a chat made during the backfill is looked up next, not after every older chat', async () => {
    const order: string[] = []
    const f = fakes(
      Array.from({ length: 5 }, (_, i) => chat(`c${i}`)),
      async (dir) => {
        order.push(dir)
        await settle()
        return 'k'
      }
    )
    const s = new RepoStamper({ ...f.deps, concurrency: 1 })
    const done = s.start()
    await settle() // c0 is being looked up, c1..c4 wait
    f.byId.set('n', chat('n'))
    s.note(f.byId.get('n')!)
    await done
    expect(order.slice(0, 2)).toEqual(['/r/c0', '/r/n'])
    expect(f.byId.get('n')?.repo).toBe('k')
  })

  it('stop() resolves only after a write already under way has ended', async () => {
    const f = fakes([chat('a')], async () => 'k')
    let release: () => void = () => {}
    let writing = false
    const write = f.deps.patchManyInPlace
    const s = new RepoStamper({
      ...f.deps,
      patchManyInPlace: async (patches) => {
        writing = true
        await new Promise<void>((r) => (release = r))
        return write(patches)
      }
    })
    s.note(f.byId.get('a')!)
    for (let i = 0; i < 4 && !writing; i++) await settle()
    expect(writing).toBe(true)
    let stopped = false
    const stop = s.stop().then(() => (stopped = true))
    await settle()
    expect(stopped).toBe(false)
    release()
    await stop
    expect(f.byId.get('a')?.repo).toBe('k') // the write in flight still lands
  })
})
