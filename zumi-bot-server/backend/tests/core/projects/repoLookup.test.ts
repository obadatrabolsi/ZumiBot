import { afterEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { pathKey } from '@zumibot/shared/projects'
import { makeGit } from '../../../src/core/git/git'
import { makeRepoLookup } from '../../../src/core/projects/repoLookup'
import { isolatedGitEnv } from '../../support/gitEnv'

const env = isolatedGitEnv
const sh = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env: env(), encoding: 'utf8' })

const tmps: string[] = []
afterEach(async () => {
  await Promise.all(tmps.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })))
})

async function tmpDir(): Promise<string> {
  const d = await fs.realpath(await fs.mkdtemp(join(os.tmpdir(), 'zumibot-repos-')))
  tmps.push(d)
  return d
}

// One repo with a commit, a subfolder and a linked worktree beside it (as /wk-prepare-task makes them).
async function setup(): Promise<{ top: string; linked: string; plain: string }> {
  const base = await tmpDir()
  const top = join(base, 'Workiom')
  await fs.mkdir(join(top, 'src'), { recursive: true })
  sh(top, 'init', '-q', '-b', 'main')
  sh(top, 'config', 'user.email', 't@example.com')
  sh(top, 'config', 'user.name', 'T')
  await fs.writeFile(join(top, 'src', 'a.txt'), 'a\n')
  sh(top, 'add', '-A')
  sh(top, 'commit', '-q', '-m', 'init')
  const linked = join(base, 'Workiom-6110')
  sh(top, 'worktree', 'add', '-q', '-b', '6110-export', linked)
  const plain = join(base, 'notes')
  await fs.mkdir(plain)
  return { top, linked, plain }
}

const repos = makeRepoLookup(makeGit(env))

describe('makeRepoLookup', () => {
  it('the main folder, a subfolder and a linked worktree outside it share one key', async () => {
    const { top, linked } = await setup()
    const key = pathKey(await fs.realpath(join(top, '.git')))
    expect(await repos.repoOf(top)).toBe(key)
    expect(await repos.repoOf(join(top, 'src'))).toBe(key)
    expect(await repos.repoOf(linked)).toBe(key)
  })

  it('a plain folder is "", a missing one null', async () => {
    const { plain } = await setup()
    expect(await repos.repoOf(plain)).toBe('')
    expect(await repos.repoOf(join(plain, 'gone'))).toBeNull()
  })

  it('a scratch folder is "" without asking git', async () => {
    const git = vi.fn()
    const home = await tmpDir()
    expect(await makeRepoLookup(git).repoOf(join(home, 'zumibot', 'cache', '2026-12-24-ab12cd34'))).toBe('')
    expect(git).not.toHaveBeenCalled()
  })

  it('a missing git binary is null, so a later start tries again', async () => {
    const { top } = await setup()
    expect(await makeRepoLookup(makeGit(() => ({ ...env(), PATH: '', Path: '' }))).repoOf(top)).toBeNull()
  })

  it('commonDir keeps the native case', async () => {
    const { top, linked } = await setup()
    const real = await fs.realpath(join(top, '.git'))
    expect(await repos.commonDir(top)).toBe(real)
    expect(await repos.commonDir(linked)).toBe(real)
  })
})
