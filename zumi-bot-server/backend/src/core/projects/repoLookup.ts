import { realpath, stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathKey } from '@zumibot/shared/projects'
import { isScratchFolder } from '@zumibot/shared/scratch'
import { GitError, type Git } from '../git/git'

const TIMEOUT_MS = 5000

/** A folder's repo, as projects compare it. '' = not a repo; null = the folder is missing or git failed: ask again later. */
export interface RepoLookup {
  /** The resolved git common dir in its native case, so a name can be read from it. */
  commonDir(dir: string): Promise<string | null>
  /** The common dir as a pathKey: every worktree of one repo gives the same one. */
  repoOf(dir: string): Promise<string | null>
}

export function makeRepoLookup(git: Git): RepoLookup {
  const commonDir = async (dir: string): Promise<string | null> => {
    // A scratch folder is never a repo; the backfill meets many of them.
    if (isScratchFolder(dir)) return ''
    if (
      !(await stat(dir).then(
        (s) => s.isDirectory(),
        () => false
      ))
    )
      return null
    try {
      const { stdout } = await git(['rev-parse', '--git-common-dir'], dir, { timeoutMs: TIMEOUT_MS })
      const raw = stdout.trim()
      return raw ? await realpath(resolve(dir, raw)) : null
    } catch (e) {
      // Only "not a repo" is an answer; a missing git or a timeout must not stamp the chat for good.
      if (e instanceof GitError && /not a git repository/i.test(e.message)) return ''
      return null
    }
  }
  return {
    commonDir,
    repoOf: async (dir) => {
      const c = await commonDir(dir)
      return c ? pathKey(c) : c
    }
  }
}
