import type { Project, ProjectInput, ResolvedFolder } from '@zumibot/shared/projects'

// The projects dialog's edits: each gives the whole input to save, so the server's parseProjectInput checks one shape.

const inputOf = (p: Project): ProjectInput => ({ id: p.id, name: p.name, repos: p.repos, folders: p.folders })

/** A place already listed leaves the project as it is. */
export function addPlace(p: Project, r: ResolvedFolder): ProjectInput {
  const input = inputOf(p)
  if (r.kind === 'repo') return p.repos.includes(r.key) ? input : { ...input, repos: [...p.repos, r.key] }
  return p.folders.includes(r.key) ? input : { ...input, folders: [...p.folders, r.key] }
}

export function removePlace(p: Project, key: string): ProjectInput {
  return { ...inputOf(p), repos: p.repos.filter((k) => k !== key), folders: p.folders.filter((k) => k !== key) }
}

/** A new project is named after the folder it starts from; the user can rename it. */
export function newProjectInput(r: ResolvedFolder): ProjectInput {
  return r.kind === 'repo' ? { name: r.name, repos: [r.key], folders: [] } : { name: r.name, repos: [], folders: [r.key] }
}
