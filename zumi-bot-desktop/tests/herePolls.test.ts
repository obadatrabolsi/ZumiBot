import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createHerePolls } from '../src/main/herePolls'

type Fake = {
  busy(): Promise<number>
  processes(): Promise<number>
  awake(): Promise<number>
  n: number
  p: number
  a: number
  fail?: boolean
}

const server = (n = 0, p = 0, a = 0): Fake => {
  const s: Fake = {
    n,
    p,
    a,
    busy: () => (s.fail ? Promise.reject(new Error('gone')) : Promise.resolve(s.n)),
    processes: () => (s.fail ? Promise.reject(new Error('gone')) : Promise.resolve(s.p)),
    awake: () => (s.fail ? Promise.reject(new Error('older')) : Promise.resolve(s.a))
  }
  return s
}

const setup = () => {
  const current = new Map<string, Fake>()
  const watched: (null | (() => Promise<number>))[] = []
  const polls = createHerePolls<Fake>({
    current: (id) => current.get(id) ?? null,
    pollMs: 2000,
    refreshMs: 500,
    watchAwake: (q) => void watched.push(q)
  })
  const run = (id: string, s: Fake): Fake => {
    current.set(id, s)
    polls.start(id, s)
    return s
  }
  return { current, watched, polls, run }
}

describe('createHerePolls', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('polls each server on its own timer, a failed read counting as none', async () => {
    const { polls, run } = setup()
    const a = run('a', server(2, 1))
    run('b', server(1, 3))
    expect(polls.countsOf('a')).toEqual({ busy: 0, processes: 0 }) // nothing read yet
    await vi.advanceTimersByTimeAsync(2000)
    expect(polls.countsOf('a')).toEqual({ busy: 2, processes: 1 })
    expect(polls.totals()).toEqual({ busy: 3, processes: 4 })
    a.fail = true
    await vi.advanceTimersByTimeAsync(2000)
    expect(polls.countsOf('a')).toEqual({ busy: 0, processes: 0 })
    expect(polls.totals()).toEqual({ busy: 1, processes: 3 })
  })

  it('counts nothing for a server that is no longer the one running', async () => {
    const { polls, run, current } = setup()
    run('a', server(2, 2))
    await vi.advanceTimersByTimeAsync(2000)
    current.set('a', server(0, 0)) // a new launch, not polled yet
    expect(polls.countsOf('a')).toEqual({ busy: 0, processes: 0 })
    expect(polls.totals()).toEqual({ busy: 0, processes: 0 })
    current.delete('a')
    expect(polls.countsOf('a')).toEqual({ busy: 0, processes: 0 })
  })

  it('stops polling a stopped server', async () => {
    const { polls, run } = setup()
    const a = run('a', server(1))
    const spy = vi.spyOn(a, 'busy')
    polls.stop('a')
    await vi.advanceTimersByTimeAsync(6000)
    expect(spy).not.toHaveBeenCalled()
    expect(polls.ids()).toEqual([])
    polls.stop('nope') // no error
  })

  it('keeps the machine awake while any server asks, and lets go when none is left', async () => {
    const { polls, run, watched } = setup()
    run('a', server(0, 0, 0))
    const b = run('b', server(0, 0, 1))
    const q = watched.at(-1)
    expect(q).toBeTypeOf('function')
    expect(await q!()).toBe(1)
    b.a = 0
    expect(await q!()).toBe(0)
    b.fail = true // an older server: no
    expect(await q!()).toBe(0)
    polls.stop('b')
    expect(watched.at(-1)).toBeTypeOf('function') // watched again without b
    polls.stop('a')
    expect(watched.at(-1)).toBeNull()
  })

  it('drops a poll a cancelled launch set up, and keeps the live one', () => {
    const { polls, run, current } = setup()
    run('a', server())
    current.delete('a') // the launch was stopped after it set up its poll
    polls.dropStale('a')
    expect(polls.ids()).toEqual([])
    run('b', server())
    polls.dropStale('b')
    expect(polls.ids()).toEqual(['b'])
  })

  it('refreshes one server within its timeout, keeping the last count when it does not answer', async () => {
    const { polls, run } = setup()
    const a = run('a', server(1, 1))
    await vi.advanceTimersByTimeAsync(2000)
    a.n = 4
    a.p = 2
    await polls.refresh('a')
    expect(polls.countsOf('a')).toEqual({ busy: 4, processes: 2 })
    a.busy = () => new Promise(() => {}) // hangs
    a.n = 9
    const pending = polls.refresh('a')!
    const caught = pending.catch((e: Error) => e.message)
    await vi.advanceTimersByTimeAsync(500)
    expect(await caught).toBe('busy timeout')
    expect(polls.countsOf('a').busy).toBe(4)
    expect(polls.refresh('none')).toBeUndefined()
  })

  it('refreshes every server and waits for each, one slow server keeping its last count', async () => {
    const { polls, run } = setup()
    expect(polls.refreshAll()).toBeUndefined()
    const a = run('a', server(0))
    const b = run('b', server(0))
    b.busy = () => new Promise(() => {})
    a.n = 3
    let done = false
    const all = polls.refreshAll()!.then(() => void (done = true))
    await vi.advanceTimersByTimeAsync(100)
    expect(done).toBe(false) // b has not answered yet
    await vi.advanceTimersByTimeAsync(400)
    await all
    expect(polls.totals().busy).toBe(3)
  })
})
