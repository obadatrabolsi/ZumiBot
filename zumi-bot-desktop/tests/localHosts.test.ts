import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { LaunchAborted } from '../src/main/localHost'
import { createLocalHosts, LocalRefusal, missingFolderError, readableFolder } from '../src/main/localHosts'

const fake = () => {
  const made: string[] = [],
    stopped: string[] = []
  return {
    made,
    stopped,
    hosts: createLocalHosts(async (id) => {
      made.push(id)
      return { id, stop: async () => void stopped.push(id) }
    })
  }
}

describe('createLocalHosts', () => {
  it('keeps one server per id and reuses it', async () => {
    const f = fake()
    const a = await f.hosts.ensure('a')
    expect(await f.hosts.ensure('a')).toBe(a)
    await f.hosts.ensure('b')
    expect(f.made).toEqual(['a', 'b'])
    expect(
      f.hosts
        .running()
        .map((r) => r.id)
        .sort()
    ).toEqual(['a', 'b'])
  })

  it('stops one without touching the other', async () => {
    const f = fake()
    await f.hosts.ensure('a')
    await f.hosts.ensure('b')
    await f.hosts.stop('a')
    expect(f.stopped).toEqual(['a'])
    expect(f.hosts.current('a')).toBeNull()
    expect(f.hosts.current('b')).not.toBeNull()
    expect(f.hosts.active()).toEqual(['b'])
  })

  it('stops all, a launch in flight included', async () => {
    const stopped: string[] = []
    let resolveLate: () => void = () => {}
    const hosts = createLocalHosts((id) =>
      id === 'late'
        ? new Promise<{ stop(): Promise<void> }>((res) => {
            resolveLate = () => res({ stop: async () => void stopped.push(id) })
          })
        : Promise.resolve({ stop: async () => void stopped.push(id) })
    )
    await hosts.ensure('a')
    const late = hosts.ensure('late')
    expect(hosts.launching('late')).toBe(true)
    expect(hosts.active().sort()).toEqual(['a', 'late'])
    const stopping = hosts.stopAll()
    resolveLate()
    await expect(late).rejects.toBeInstanceOf(LaunchAborted)
    await stopping
    expect(stopped.sort()).toEqual(['a', 'late'])
    expect(hosts.active()).toEqual([])
    expect(hosts.running()).toEqual([])
  })

  it('forgets a server that died on its own', async () => {
    const f = fake()
    const s = await f.hosts.ensure('a')
    f.hosts.forget('a', s)
    expect(f.hosts.current('a')).toBeNull()
    await f.hosts.ensure('a')
    expect(f.made).toEqual(['a', 'a'])
  })

  it('stopping or forgetting an id it never saw is no error', async () => {
    const f = fake()
    await expect(f.hosts.stop('nope')).resolves.toBeUndefined()
    expect(() => f.hosts.forget('nope', { id: 'x', stop: async () => {} })).not.toThrow()
    expect(f.hosts.launching('nope')).toBe(false)
  })

  it('names the missing folder', () =>
    expect(missingFolderError('Work', '/x/.claude-work')).toBe('The Claude account folder for Work is missing: /x/.claude-work'))

  it('marks a refusal the shell made before starting anything', () => {
    const e = new LocalRefusal('no')
    expect(e).toBeInstanceOf(Error)
    expect(e.message).toBe('no')
  })

  it('accepts an account folder only when it is a folder it can read, and never makes one', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zb-folder-'))
    try {
      const file = join(dir, 'a-file')
      writeFileSync(file, 'x')
      const missing = join(dir, 'gone')
      expect(readableFolder(dir)).toBe(true)
      expect(readableFolder(file)).toBe(false)
      expect(readableFolder(missing)).toBe(false)
      expect(readableFolder(missing)).toBe(false) // asking did not make it
      const denied = {
        statSync: () => ({ isDirectory: () => true }),
        accessSync: () => {
          throw Object.assign(new Error('EACCES'), { code: 'EACCES' })
        }
      }
      expect(readableFolder(dir, denied)).toBe(false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
