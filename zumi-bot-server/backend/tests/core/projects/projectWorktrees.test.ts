import { afterEach, describe, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { promises as fs } from 'node:fs'
import os from 'node:os'
import { join } from 'node:path'
import { pathKey } from '@zumibot/shared/projects'
import { makeGit } from '../../../src/core/git/git'
import { listProjectWorktrees } from '../../../src/core/projects/projectWorktrees'
import { isolatedGitEnv } from '../../support/gitEnv'

const env = isolatedGitEnv
const sh = (cwd: string, ...args: string[]): string => execFileSync('git', args, { cwd, env: env(), encoding: 'utf8' })

const tmps: string[] = []
afterEach(async () => {
  await Promise.all(tmps.splice(0).map((d) => fs.rm(d, { recursive: true, force: true })))
})

describe('listProjectWorktrees', () => {
  it("lists each repo's checkouts, main first, with branches and native paths; gone repos and plain folders add nothing", async () => {
    const base = await fs.realpath(await fs.mkdtemp(join(os.tmpdir(), 'zumibot-ptrees-')))
    tmps.push(base)
    const top = join(base, 'Workiom')
    await fs.mkdir(top)
    sh(top, 'init', '-q', '-b', 'main')
    sh(top, 'config', 'user.email', 't@example.com')
    sh(top, 'config', 'user.name', 'T')
    await fs.writeFile(join(top, 'a.txt'), 'a\n')
    sh(top, 'add', '-A')
    sh(top, 'commit', '-q', '-m', 'init')
    const linked = join(base, 'Workiom-6110')
    sh(top, 'worktree', 'add', '-q', '-b', '6110-export', linked)
    const repo = pathKey(await fs.realpath(join(top, '.git')))
    const git = vi.fn(makeGit(env))
    const trees = await listProjectWorktrees(git, {
      id: 'w',
      name: 'W',
      repos: [repo, pathKey(join(base, 'gone', '.git'))],
      folders: [pathKey(base)]
    })
    expect(trees).toEqual([
      { repo, path: top, branch: 'main', main: true },
      { repo, path: linked, branch: '6110-export', main: false }
    ])
    expect(git.mock.calls[0]![0]).toEqual(['--no-optional-locks', 'worktree', 'list', '--porcelain'])
    expect(git.mock.calls[0]![1]).toBe(repo)
  })

  it('logs a failing repo by the error name only, never its path', async () => {
    const base = await fs.realpath(await fs.mkdtemp(join(os.tmpdir(), 'zumibot-ptrees-')))
    tmps.push(base)
    const repo = join(base, 'Secret-Repo', '.git')
    await fs.mkdir(repo, { recursive: true })
    // As git's safe.directory refusal reads: the repo's path is in the message.
    const git = vi.fn(async () => {
      throw new Error(`fatal: detected dubious ownership in repository at '${repo}'`)
    })
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    try {
      expect(await listProjectWorktrees(git, { id: 'w', name: 'W', repos: [repo], folders: [] })).toEqual([])
      expect(err).toHaveBeenCalledTimes(1)
      expect(String(err.mock.calls[0]![0])).not.toContain('Secret-Repo')
    } finally {
      err.mockRestore()
    }
  })
})
