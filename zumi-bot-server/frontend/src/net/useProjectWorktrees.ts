import { useCallback, useEffect, useRef, useState } from 'react'
import type { Project, ProjectWorktree } from '@zumibot/shared/projects'
import { api } from '../api'

const none: ProjectWorktree[] = []

/**
 * The chosen project's worktrees, for the rows' branch chips and the new chat's folder list. Asked when the project
 * changes, on connect, on window focus (a worktree made in a terminal) and when the running count drops (a turn ended,
 * so one may have been added or switched): never while rendering. A failure keeps the last list.
 */
export function useProjectWorktrees(project: Project | null, connected: boolean, running: number): ProjectWorktree[] {
  const [got, setGot] = useState<{ id: string; trees: ProjectWorktree[] } | null>(null)
  const seq = useRef(0)
  const id = project?.id ?? null
  // A save that changes the repos asks again, as a change of project does.
  const repos = project?.repos.join('\n') ?? ''

  const load = useCallback((pid: string): void => {
    const mine = ++seq.current // an answer for a project no longer chosen, or an older ask, is dropped
    api.projects.worktrees(pid).then(
      (trees) => {
        if (mine === seq.current) setGot({ id: pid, trees })
      },
      () => {}
    )
  }, [])

  useEffect(() => {
    if (id !== null && connected) load(id)
  }, [id, repos, connected, load])

  const lastRunning = useRef(running)
  useEffect(() => {
    if (running < lastRunning.current && id !== null && connected) load(id)
    lastRunning.current = running
  }, [running, id, connected, load])

  useEffect(() => {
    if (id === null) return
    const onFocus = (): void => load(id)
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [id, load])

  return got !== null && got.id === id ? got.trees : none
}
