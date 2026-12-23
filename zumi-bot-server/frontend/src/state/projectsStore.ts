import type { Project } from '@zumibot/shared/projects'

export interface ProjectsState {
  projects: Project[]
  loaded: boolean
}

export interface ProjectsStoreDeps {
  list(): Promise<Project[]>
  onChanged(cb: (list: Project[]) => void): () => void
}

export interface ProjectsStore {
  getState(): ProjectsState
  subscribe(listener: () => void): () => void
  /** Reloads the list (App calls it on every connect). */
  resync(onError?: (e: unknown) => void): void
  /** Shows a saved project at once; the push may come a moment later. */
  saved(p: Project): void
  /** The list a remove answered with. */
  removed(list: Project[]): void
}

const noop = (): void => {}

export function createProjectsStore(deps: ProjectsStoreDeps): ProjectsStore {
  let state: ProjectsState = { projects: [], loaded: false }
  const listeners = new Set<() => void>()
  let stop: (() => void) | null = null
  let pushes = 0 // a load answer counts only if no push came while it was asked

  const set = (next: ProjectsState): void => {
    state = next
    for (const l of [...listeners]) l()
  }

  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener)
    if (stop === null)
      stop = deps.onChanged((projects) => {
        pushes++
        set({ ...state, projects })
      })
    return () => {
      listeners.delete(listener)
      if (listeners.size === 0) {
        stop?.()
        stop = null
      }
    }
  }

  const resync = (onError: (e: unknown) => void = noop): void => {
    const asked = pushes
    deps.list().then((projects) => {
      // The handler reads the file while a save may land: a push after the ask holds the newer list.
      set(asked === pushes ? { projects, loaded: true } : { ...state, loaded: true })
    }, onError)
  }

  const saved = (p: Project): void => {
    const list = state.projects
    const projects = list.some((q) => q.id === p.id) ? list.map((q) => (q.id === p.id ? p : q)) : [...list, p]
    set({ ...state, projects })
  }

  const removed = (projects: Project[]): void => set({ ...state, projects })

  return { getState: () => state, subscribe, resync, saved, removed }
}
