// Projects (projects.md): a named filter over the sidebar. Pure: the frontend imports this file too, so no `node:` modules.
import type { ChatMeta } from './types'
import { sidebarFolder } from './worktree'

/**
 * `repos` hold a repo's resolved git common dir, `folders` a plain folder's path, each in the case it was picked in so the
 * dialog and a new chat's folder read as on disk. Compare them through pathKey: a chat's `repo` is one.
 */
export interface Project {
  id: string
  name: string
  repos: string[]
  folders: string[]
}

/** What a save sends: no id makes a new project. */
export interface ProjectInput {
  id?: string
  name: string
  repos: string[]
  folders: string[]
}

/** One checkout of a project's repo, as `git worktree list` gives it; `path` keeps the native case. */
export interface ProjectWorktree {
  repo: string
  path: string
  branch: string | null // null = detached HEAD
  main: boolean
}

/** A picked folder, as the server read it: a repo (key = its common dir) or a plain folder, in its native case. */
export interface ResolvedFolder {
  kind: 'repo' | 'folder'
  key: string
  name: string
}

export const PROJECTS_MAX = 50
export const PROJECT_PLACES_MAX = 20
export const PROJECT_NAME_MAX = 60
export const PROJECT_PATH_MAX = 4096
export const PROJECT_ID_RE = /^[A-Za-z0-9-]{1,64}$/

const WINDOWS_PATH = /^[A-Za-z]:[\\/]|^[\\/]{2}[^\\/]/

/**
 * One spelling per folder, so `C:/Users/x/`, `c:\users\x` and git's own output compare equal. Windows paths fold case
 * (its disks don't care); POSIX ones keep it. Read from the path's shape, so the browser needs no server platform.
 */
export function pathKey(p: string): string {
  if (WINDOWS_PATH.test(p)) {
    const k = p.replace(/\//g, '\\').toLowerCase()
    return /^[a-z]:\\$/.test(k) ? k : k.replace(/\\+$/, '')
  }
  return p === '/' ? p : p.replace(/\/+$/, '') || '/'
}

/** `key` is `parentKey` or a folder below it; `c:\ab` is not under `c:\a`. Both are pathKeys. */
export function isUnder(key: string, parentKey: string): boolean {
  if (key === parentKey) return true
  const sep = WINDOWS_PATH.test(parentKey) ? '\\' : '/'
  const prefix = parentKey.endsWith(sep) ? parentKey : parentKey + sep
  return key.startsWith(prefix)
}

const isAbsolute = (p: string): boolean => WINDOWS_PATH.test(p) || p.startsWith('/')

/** pathKey without the case fold: one separator, no trailing one but a root's. */
function trimPlace(p: string): string {
  if (!WINDOWS_PATH.test(p)) return pathKey(p)
  const k = p.replace(/\//g, '\\')
  return /^[a-z]:\\$/i.test(k) ? k : k.replace(/\\+$/, '')
}

function places(v: unknown): string[] | null {
  if (!Array.isArray(v) || v.length > PROJECT_PLACES_MAX) return null
  const out: string[] = []
  for (const p of v) {
    if (typeof p !== 'string' || p.length === 0 || p.length > PROJECT_PATH_MAX || !isAbsolute(p)) return null
    if (!out.some((q) => pathKey(q) === pathKey(p))) out.push(trimPlace(p))
  }
  return out
}

/** A save's input checked and folded, or null when it is not one. */
export function parseProjectInput(v: unknown): ProjectInput | null {
  if (typeof v !== 'object' || v === null) return null
  const o = v as Record<string, unknown>
  if (o.id !== undefined && (typeof o.id !== 'string' || !PROJECT_ID_RE.test(o.id))) return null
  if (typeof o.name !== 'string') return null
  const name = o.name.trim()
  if (name === '' || name.length > PROJECT_NAME_MAX) return null
  const repos = places(o.repos)
  const folders = places(o.folders)
  if (!repos || !folders) return null
  return { ...(typeof o.id === 'string' ? { id: o.id } : {}), name, repos, folders }
}

/** projects.json's list: entries that don't read are dropped (and a repeated id), so one bad entry never hides the rest. */
export function parseProjects(v: unknown): Project[] {
  const list = typeof v === 'object' && v !== null ? (v as { projects?: unknown }).projects : undefined
  if (!Array.isArray(list)) return []
  const out: Project[] = []
  for (const e of list.slice(0, PROJECTS_MAX)) {
    const p = parseProjectInput(e)
    if (p?.id !== undefined && !out.some((q) => q.id === p.id)) out.push({ id: p.id, name: p.name, repos: p.repos, folders: p.folders })
  }
  return out
}

/** By place only: the chat's repo is one of the project's, or its folder is one of its plain folders or below one. */
export function placedIn(chat: Pick<ChatMeta, 'repo' | 'cwd' | 'worktree'>, p: Project): boolean {
  if (chat.repo && p.repos.some((r) => pathKey(r) === chat.repo)) return true
  if (p.folders.length === 0) return false
  const folder = pathKey(sidebarFolder(chat))
  return p.folders.some((f) => isUnder(folder, pathKey(f)))
}

/**
 * Whether a chat is in project `projectId`: by place, or by the stamp it got when made there with no repo. The stamp
 * counts only when no project holds the chat by place, so a repo's chat is never pulled out of its repo's project.
 */
export function inProject(
  chat: Pick<ChatMeta, 'repo' | 'cwd' | 'worktree' | 'project' | 'embed'>,
  projectId: string,
  projects: readonly Project[]
): boolean {
  if (chat.embed) return false
  const p = projects.find((q) => q.id === projectId)
  if (!p) return false
  if (placedIn(chat, p)) return true
  return chat.project === projectId && !projects.some((q) => placedIn(chat, q))
}

/** The repo's own checkout for a common dir `<top>/.git`; null for a bare repo, which has none. */
export function repoMainFolder(repoKey: string): string | null {
  const m = /^(.*)[\\/]\.git$/.exec(repoKey)
  if (!m) return null
  const top = m[1]!
  return top === '' ? '/' : /^[a-z]:$/i.test(top) ? `${top}\\` : top
}
