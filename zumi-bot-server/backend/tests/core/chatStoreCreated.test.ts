import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import type { ChatMeta } from '@zumibot/shared/types'
import { ChatStore } from '../../src/core/store/chatStore'

let dir: string
beforeEach(async () => {
  dir = await fs.mkdtemp(join(os.tmpdir(), 'zumibot-created-'))
})
afterEach(() => fs.rm(dir, { recursive: true, force: true }))

describe('ChatStore created listener', () => {
  it('tells the listener after the chat is saved, and keeps repo and project from extra', async () => {
    const store = new ChatStore(dir)
    const seen: { meta: ChatMeta; listed: boolean }[] = []
    store.setCreatedListener((meta) => {
      void store.get(meta.id).then((m) => seen.push({ meta, listed: m !== null }))
    })
    const a = await store.create('dev', '/r/a', { repo: 'k', project: 'p1' })
    const g = await store.createGroup(['dev'], '/r/g', '', { repo: '', project: 'p2' })
    await new Promise((r) => setTimeout(r, 10))
    expect(a).toMatchObject({ repo: 'k', project: 'p1' })
    expect(g).toMatchObject({ repo: '', project: 'p2' })
    expect(seen.map((s) => [s.meta.id, s.listed])).toEqual([
      [a.id, true],
      [g.id, true]
    ])
    expect('repo' in (await store.create('dev', '/r/b'))).toBe(false)
  })

  it('patchManyInPlace patches several chats in one go, keeps updatedAt, skips a null patch and an unknown id', async () => {
    const store = new ChatStore(dir)
    store.setCreatedListener(() => {})
    const a = await store.create('dev', '/r/a')
    const b = await store.create('dev', '/r/b')
    const c = await store.create('dev', '/r/c', { repo: 'x' })
    const fill = (cur: ChatMeta) => (cur.repo === undefined ? { repo: 'k' } : null)
    const saved = await store.patchManyInPlace(
      new Map([
        [a.id, fill],
        [b.id, fill],
        [c.id, fill],
        ['gone', fill]
      ])
    )
    expect(saved.map((m) => m.id).sort()).toEqual([a.id, b.id].sort())
    expect(await store.get(a.id)).toMatchObject({ repo: 'k', updatedAt: a.updatedAt })
    expect((await store.get(c.id))?.repo).toBe('x')
    // What it wrote is on disk: a fresh store reads it back.
    expect((await new ChatStore(dir).get(b.id))?.repo).toBe('k')
  })

  it('a throwing listener never fails the create', async () => {
    const store = new ChatStore(dir)
    store.setCreatedListener(() => {
      throw new Error('boom')
    })
    await expect(store.create('dev', '/r/a')).resolves.toMatchObject({ agentName: 'dev' })
  })
})
