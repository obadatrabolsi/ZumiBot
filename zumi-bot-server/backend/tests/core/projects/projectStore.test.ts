import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { PROJECTS_MAX } from '@zumibot/shared/projects'
import { ProjectStore } from '../../../src/core/projects/projectStore'

let dir: string
let store: ProjectStore
let n: number

beforeEach(async () => {
  dir = await fs.mkdtemp(join(os.tmpdir(), 'zumibot-projects-'))
  n = 0
  store = new ProjectStore(dir, () => `id-${++n}`)
})
afterEach(() => fs.rm(dir, { recursive: true, force: true }))

describe('ProjectStore', () => {
  it('reads a missing file as no projects', async () => {
    expect(await store.list()).toEqual([])
  })

  it('save gives a new project an id and writes it 0600', async () => {
    const p = await store.save({ name: 'W', repos: ['c:\\r\\w\\.git'], folders: [] })
    expect(p).toEqual({ id: 'id-1', name: 'W', repos: ['c:\\r\\w\\.git'], folders: [] })
    expect(await store.list()).toEqual([p])
    expect(JSON.parse(await fs.readFile(join(dir, 'projects.json'), 'utf8'))).toEqual({ v: 1, projects: [p] })
    if (process.platform !== 'win32') expect((await fs.stat(join(dir, 'projects.json'))).mode & 0o777).toBe(0o600)
    // A fresh store reads what was written.
    expect(await new ProjectStore(dir).list()).toEqual([p])
  })

  it('save with an id replaces that project in place; an unknown id is refused', async () => {
    const a = await store.save({ name: 'A', repos: [], folders: ['/a'] })
    const b = await store.save({ name: 'B', repos: [], folders: ['/b'] })
    const a2 = await store.save({ id: a.id, name: 'A2', repos: [], folders: ['/a', '/c'] })
    expect(await store.list()).toEqual([a2, b])
    await expect(store.save({ id: 'nope', name: 'X', repos: [], folders: [] })).rejects.toThrow('Project not found')
  })

  it('remove drops only that project; an unknown id leaves the list as it is', async () => {
    const a = await store.save({ name: 'A', repos: [], folders: [] })
    const b = await store.save({ name: 'B', repos: [], folders: [] })
    expect(await store.remove(a.id)).toEqual([b])
    expect(await store.remove('nope')).toEqual([b])
    expect(await store.list()).toEqual([b])
  })

  it(`refuses a ${PROJECTS_MAX + 1}th project`, async () => {
    for (let i = 0; i < PROJECTS_MAX; i++) await store.save({ name: `P${i}`, repos: [], folders: [] })
    await expect(store.save({ name: 'one more', repos: [], folders: [] })).rejects.toThrow(`Too many projects (${PROJECTS_MAX} at most)`)
  })

  it('sets an unreadable file aside instead of writing over it', async () => {
    await fs.writeFile(join(dir, 'projects.json'), '{oops')
    expect(await store.list()).toEqual([])
    expect((await fs.readdir(dir)).some((f) => f.startsWith('projects.json.corrupt-'))).toBe(true)
    const p = await store.save({ name: 'W', repos: [], folders: [] })
    expect(await store.list()).toEqual([p])
  })
})
