import { useSyncExternalStore } from 'react'
import { api } from './api'
import { createProjectsStore, type ProjectsState } from './state/projectsStore'

// One store for the page: App's resync loads it on every connect, and `projects:changed` pushes replace it.
export const projectsStore = createProjectsStore({
  list: () => api.projects.list(),
  onChanged: (cb) => api.projects.onChanged(cb)
})

export function useProjects(): ProjectsState & { store: typeof projectsStore } {
  const state = useSyncExternalStore(projectsStore.subscribe, projectsStore.getState)
  return { ...state, store: projectsStore }
}
