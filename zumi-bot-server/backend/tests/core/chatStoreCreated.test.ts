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

  it('a throwing listener never fails the create', async () => {
    const store = new ChatStore(dir)
    store.setCreatedListener(() => {
      throw new Error('boom')
    })
    await expect(store.create('dev', '/r/a')).resolves.toMatchObject({ agentName: 'dev' })
  })
})
