import { describe, expect, it } from 'vitest'
import type { Project } from '@zumibot/shared/projects'
import { createProjectsStore } from '../../src/state/projectsStore'

const p = (id: string, name = id): Project => ({ id, name, repos: [], folders: [`/f/${id}`] })

function deferred<T>(): { promise: Promise<T>; resolve(v: T): void; reject(e: unknown): void } {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function setup() {
  const answers: ReturnType<typeof deferred<Project[]>>[] = []
  let push: ((l: Project[]) => void) | null = null
  let offs = 0
  const store = createProjectsStore({
    list: () => {
      const d = deferred<Project[]>()
      answers.push(d)
      return d.promise
    },
    onChanged: (cb) => {
      push = cb
      return () => {
        push = null
        offs++
      }
    }
  })
  return { store, answers, push: (l: Project[]) => push!(l), listening: () => push !== null, offs: () => offs }
}

const tick = () => new Promise((r) => setTimeout(r, 0))

describe('createProjectsStore', () => {
  it('starts empty and not loaded; a load sets the list and loaded', async () => {
    const s = setup()
    expect(s.store.getState()).toEqual({ projects: [], loaded: false })
    s.store.resync()
    s.answers[0]!.resolve([p('a')])
    await tick()
    expect(s.store.getState()).toEqual({ projects: [p('a')], loaded: true })
  })
  it('listens for pushes from the first listener to the last, and a push replaces the list', () => {
    const s = setup()
    const off = s.store.subscribe(() => {})
    expect(s.listening()).toBe(true)
    s.push([p('b')])
    expect(s.store.getState().projects).toEqual([p('b')])
    off()
    expect(s.listening()).toBe(false)
    expect(s.offs()).toBe(1)
  })
  it('a load answer that lands after a push never overwrites the push, but still marks the list loaded', async () => {
    const s = setup()
    s.store.subscribe(() => {})
    s.store.resync()
    s.push([p('new')])
    s.answers[0]!.resolve([p('old')])
    await tick()
    expect(s.store.getState()).toEqual({ projects: [p('new')], loaded: true })
  })
  it('a later load after the push is kept', async () => {
    const s = setup()
    s.store.subscribe(() => {})
    s.push([p('new')])
    s.store.resync()
    s.answers[0]!.resolve([p('newer')])
    await tick()
    expect(s.store.getState().projects).toEqual([p('newer')])
  })
  it('saved upserts in place at once; removed replaces the list', () => {
    const s = setup()
    s.store.subscribe(() => {})
    s.push([p('a'), p('b')])
    s.store.saved(p('a', 'Renamed'))
    expect(s.store.getState().projects.map((x) => x.name)).toEqual(['Renamed', 'b'])
    s.store.saved(p('c'))
    expect(s.store.getState().projects.map((x) => x.id)).toEqual(['a', 'b', 'c'])
    s.store.removed([p('b')])
    expect(s.store.getState().projects).toEqual([p('b')])
  })
  it('a failed load calls onError and keeps the state', async () => {
    const s = setup()
    const errors: unknown[] = []
    s.store.resync((e) => errors.push(e))
    s.answers[0]!.reject(new Error('down'))
    await tick()
    expect(errors).toHaveLength(1)
    expect(s.store.getState()).toEqual({ projects: [], loaded: false })
  })
  it('tells listeners of each change', () => {
    const s = setup()
    let n = 0
    s.store.subscribe(() => n++)
    s.push([p('a')])
    s.store.saved(p('b'))
    expect(n).toBe(2)
  })
})
