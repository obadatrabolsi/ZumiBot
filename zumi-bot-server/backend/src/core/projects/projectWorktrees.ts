import { stat } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Project, ProjectWorktree } from '@zumibot/shared/projects'
import { parseWorktreeList } from '../git/agentTree'
import type { Git } from '../git/git'

const TIMEOUT_MS = 5000

/**
 * Every checkout of a project's repos: the new-chat folder menu lists them, and each sidebar row's branch chip reads its
 * branch from here (most worktrees come from `/wk-prepare-task`, so the chat meta holds no branch). Git runs in the common
 * dir itself, which works for any repo. A repo that is gone or fails is left out; plain folders have no checkouts.
 */
export async function listProjectWorktrees(git: Git, project: Project): Promise<ProjectWorktree[]> {
  const out: ProjectWorktree[] = []
  for (const repo of project.repos) {
    if (
      !(await stat(repo).then(
        (s) => s.isDirectory(),
        () => false
      ))
    )
      continue
    try {
      const { stdout } = await git(['--no-optional-locks', 'worktree', 'list', '--porcelain'], repo, { timeoutMs: TIMEOUT_MS })
      for (const e of parseWorktreeList(stdout)) out.push({ repo, path: resolve(e.path), branch: e.branch, main: e.main })
    } catch (err) {
      // The name only: git's message holds the repo's path.
      console.error(`projects: listing the worktrees of a repo failed: ${err instanceof Error ? err.name : 'error'}`)
    }
  }
  return out
}
