import { inProject, isUnder, pathKey, repoMainFolder, type Project, type ProjectWorktree } from '@zumibot/shared/projects'
import type { ChatMeta } from '@zumibot/shared/types'
import type { TodoItem } from '@zumibot/shared/todos'
import { isUnread } from '@zumibot/shared/unread'

// The sidebar's project view (docs/architecture/projects.md): which chats show, and the work marks the switcher,
// folded agents and folded sections carry. Pure, so the view reads only data every tab already has.

export interface WorkCount {
  running: number
  waiting: number
  unread: number
}
export type WorkMark = 'waiting' | 'running' | 'unread' | null

/** projectWork's key for chats in no project. Project ids never are '' (PROJECT_ID_RE). */
export const NO_PROJECT = ''

const ZERO: WorkCount = { running: 0, waiting: 0, unread: 0 }

/** One slot per chat, as the sidebar's own badge: a chat waiting on the user is not running, a running one not unread. */
export function chatWork(chat: ChatMeta, pending: Record<string, number>): WorkCount {
  if ((pending[chat.id] ?? 0) > 0) return { running: 0, waiting: 1, unread: 0 }
  if (chat.inFlight) return { running: 1, waiting: 0, unread: 0 }
  if (isUnread(chat)) return { running: 0, waiting: 0, unread: 1 }
  return { ...ZERO }
}

export function sumWork(list: readonly WorkCount[]): WorkCount {
  const out = { ...ZERO }
  for (const w of list) {
    out.running += w.running
    out.waiting += w.waiting
    out.unread += w.unread
  }
  return out
}

/** Waiting first: it is the one that needs the user. */
export function markOf(w: WorkCount): WorkMark {
  if (w.waiting > 0) return 'waiting'
  if (w.running > 0) return 'running'
  if (w.unread > 0) return 'unread'
  return null
}

/** The switcher row's line; unread is left out, the dot says it. */
export function workLine(w: WorkCount): string {
  const parts: string[] = []
  if (w.running > 0) parts.push(`${w.running} running`)
  if (w.waiting > 0) parts.push(`${w.waiting} waiting`)
  return parts.join(' · ')
}

/** The stored choice, or All (null) when it names a removed project or the list has not loaded yet. */
export function chosenProject(storedId: string | null, projects: readonly Project[], loaded: boolean): Project | null {
  if (!loaded || storedId === null) return null
  return projects.find((p) => p.id === storedId) ?? null
}

/**
 * The chats the sidebar lists. Under All the list itself; in a project its chats in the input order (the sidebar sorts),
 * plus the open chat when it is outside, so opening a chat from search or the palette never hides it.
 */
export function viewChats(
  chats: readonly ChatMeta[],
  project: Project | null,
  projects: readonly Project[],
  openId: string | null
): { chats: ChatMeta[]; outside: string | null } {
  if (project === null) return { chats: chats as ChatMeta[], outside: null }
  let outside: string | null = null
  const out = chats.filter((c) => {
    if (inProject(c, project.id, projects)) return true
    if (c.id === openId) {
      outside = c.id
      return true
    }
    return false
  })
  return { chats: out, outside }
}

export function chatIdsIn(chats: readonly ChatMeta[], project: Project, projects: readonly Project[]): Set<string> {
  return new Set(chats.filter((c) => inProject(c, project.id, projects)).map((c) => c.id))
}

/** Per project id, and NO_PROJECT for chats in none. A chat whose repo two projects list counts in both. */
export function projectWork(
  chats: readonly ChatMeta[],
  projects: readonly Project[],
  pending: Record<string, number>
): Record<string, WorkCount> {
  const out: Record<string, WorkCount> = { [NO_PROJECT]: { ...ZERO } }
  for (const p of projects) out[p.id] = { ...ZERO }
  for (const c of chats) {
    const w = chatWork(c, pending)
    const homes = projects.filter((p) => inProject(c, p.id, projects))
    for (const p of homes.length > 0 ? homes.map((h) => h.id) : [NO_PROJECT]) out[p] = sumWork([out[p]!, w])
  }
  return out
}

/** What the closed switcher shows: work in every chat outside the chosen project. Nothing under All, which shows it all. */
export function elsewhereWork(
  chats: readonly ChatMeta[],
  project: Project | null,
  projects: readonly Project[],
  pending: Record<string, number>
): WorkCount {
  if (project === null) return { ...ZERO }
  return sumWork(chats.filter((c) => !inProject(c, project.id, projects)).map((c) => chatWork(c, pending)))
}

export function switcherMark(elsewhere: WorkCount): { kind: 'waiting' | 'running'; label: string } | null {
  if (elsewhere.waiting > 0) return { kind: 'waiting', label: `${elsewhere.waiting} waiting elsewhere` }
  if (elsewhere.running > 0) return { kind: 'running', label: `${elsewhere.running} elsewhere` }
  return null
}

/**
 * Each folded agent's mark: its own chats, and rooms where it is the one at work (as agentIsWorking). One pass over the
 * chats for every agent, since the sidebar asks for each agent on every render.
 */
export function workByAgent(chats: readonly ChatMeta[], pending: Record<string, number>): Map<string, WorkCount> {
  const out = new Map<string, WorkCount>()
  for (const c of chats) {
    const w = chatWork(c, pending)
    const names = c.group ? new Set(c.group.active.map((t) => t.agent)) : [c.agentName]
    for (const n of names) out.set(n, sumWork([out.get(n) ?? ZERO, w]))
  }
  return out
}

/** The Website section's chats: all under All; in a project only the open one, so opening a visitor's chat never hides it. */
export function websiteInView(website: readonly ChatMeta[], project: Project | null, openId: string | null): ChatMeta[] {
  if (project === null) return website as ChatMeta[]
  return website.filter((c) => c.id === openId)
}

/** The row's branch chip: the deepest listed worktree holding the chat's folder, else the chat's own worktree branch. */
export function branchOf(chat: Pick<ChatMeta, 'cwd' | 'worktree'>, trees: readonly ProjectWorktree[]): string | null {
  const key = pathKey(chat.cwd)
  let best: ProjectWorktree | null = null
  let bestLen = -1
  for (const t of trees) {
    const k = pathKey(t.path)
    if (k.length > bestLen && isUnder(key, k)) {
      best = t
      bestLen = k.length
    }
  }
  return best?.branch ?? chat.worktree?.branch ?? null
}

/** Where a new chat starts in the project: the first repo's main checkout, else the first plain folder. */
export function startFolder(project: Project, trees: readonly ProjectWorktree[]): string | null {
  const repo = project.repos[0]
  if (repo !== undefined) {
    const main = trees.find((t) => t.repo === repo && t.main)
    if (main) return main.path
    const top = repoMainFolder(repo)
    if (top !== null) return top
  }
  return project.folders[0] ?? null
}

/**
 * Whether a picked folder is one of the project's own: a listed worktree, the repo's main checkout or a plain folder, or
 * below one. A draft's folder from another project fails it, so a switch never sends an agent into the wrong repo.
 */
export function folderInProject(cwd: string, project: Project, trees: readonly ProjectWorktree[]): boolean {
  const key = pathKey(cwd)
  const homes = [...trees.map((t) => t.path), ...project.repos.flatMap((r) => repoMainFolder(r) ?? []), ...project.folders]
  return homes.some((h) => isUnder(key, pathKey(h)))
}

/** The new chat's folder list in a project: each worktree with its branch, main first, the rest in git's order. */
export function projectFolderRows(trees: readonly ProjectWorktree[]): { cwd: string; branch: string | null; main: boolean }[] {
  const rows = trees.map((t) => ({ cwd: t.path, branch: t.branch, main: t.main }))
  return [...rows.filter((r) => r.main), ...rows.filter((r) => !r.main)]
}

/** The task board in a project: cards made in one of its chats or handed to one. Cards with no chat show under All only. */
export function boardInProject<B extends { open: TodoItem[]; done: TodoItem[] }>(board: B, ids: ReadonlySet<string>): B {
  const keep = (t: TodoItem): boolean =>
    (t.from.chatId !== null && ids.has(t.from.chatId)) || (t.task !== undefined && ids.has(t.task.chatId))
  return { ...board, open: board.open.filter(keep), done: board.done.filter(keep) }
}
