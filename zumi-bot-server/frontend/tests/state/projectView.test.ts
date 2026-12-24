import { describe, expect, it } from 'vitest'
import type { Project, ProjectWorktree } from '@zumibot/shared/projects'
import type { ChatMeta, ChatWorktree, GroupInfo } from '@zumibot/shared/types'
import type { TodoItem } from '@zumibot/shared/todos'
import {
  NO_PROJECT,
  boardInProject,
  branchOf,
  chatIdsIn,
  chatWork,
  chosenProject,
  elsewhereWork,
  folderInProject,
  markOf,
  projectFolderRows,
  projectWork,
  startFolder,
  sumWork,
  switcherMark,
  viewChats,
  websiteInView,
  workByAgent,
  workLine
} from '../../src/state/projectView'

const W: Project = { id: 'w', name: 'Workiom', repos: ['c:\\r\\workiom\\.git'], folders: [] }
const N: Project = { id: 'n', name: 'Notes', repos: [], folders: ['/home/a/notes'] }
const all = [W, N]
const WREPO = W.repos[0]!

const chat = (id: string, o: Partial<ChatMeta> = {}): ChatMeta => ({
  id,
  agentName: 'developer',
  sessionId: null,
  cwd: 'C:\\r\\Workiom',
  title: id,
  createdAt: 1,
  updatedAt: 1,
  inFlight: false,
  ...o
})
const room = (active: string[]): GroupInfo =>
  ({ members: ['developer', 'tester'], active: active.map((agent) => ({ agent })) }) as unknown as GroupInfo

const a = chat('a', { repo: WREPO, inFlight: true })
const b = chat('b', { repo: WREPO })
const c = chat('c', { cwd: '/z/zumibot/cache/2026-12-24-ab12cd34', repo: '', project: 'w' })
const d = chat('d', { cwd: '/home/a/notes/x', repo: '', agentName: 'writer' })
const e = chat('e', { cwd: '/tmp/e', repo: '', agentName: 'writer', replyAt: 5, seenAt: 1 })
const f = chat('f', { repo: WREPO, project: 'n' })
const r = chat('r', { agentName: '', repo: WREPO, inFlight: true, group: room(['developer']) })
const list = [a, b, c, d, e, f, r]

describe('websiteInView', () => {
  const site = [chat('s1', { embed: { embedId: 'e', visitorId: 'v1' } }), chat('s2', { embed: { embedId: 'e', visitorId: 'v2' } })]
  it('lists every website chat under All, and in a project only the open one', () => {
    expect(websiteInView(site, null, null)).toEqual(site)
    expect(websiteInView(site, W, null)).toEqual([])
    expect(websiteInView(site, W, 's2')).toEqual([site[1]])
    expect(websiteInView(site, W, 'a')).toEqual([])
  })
})

describe('viewChats', () => {
  it("keeps the project's chats in order and adds the open chat from outside, marked", () => {
    const v = viewChats(list, W, all, 'e')
    expect(v.chats.map((x) => x.id)).toEqual(['a', 'b', 'c', 'e', 'f', 'r'])
    expect(v.outside).toBe('e')
  })
  it('under All is the list itself', () => {
    const v = viewChats(list, null, all, 'e')
    expect(v.chats).toBe(list)
    expect(v.outside).toBeNull()
  })
  it('an open chat inside the project is not marked outside', () => {
    expect(viewChats(list, W, all, 'a').outside).toBeNull()
  })
  it('with no open chat leaves out a chat made under All, so it is never reused in a project', () => {
    expect(viewChats(list, W, all, null).chats.map((x) => x.id)).not.toContain('e')
  })
  it('an open id that names no chat adds nothing', () => {
    const v = viewChats(list, W, all, 'gone')
    expect(v.chats.map((x) => x.id)).toEqual(['a', 'b', 'c', 'f', 'r'])
    expect(v.outside).toBeNull()
  })
})

describe('chatIdsIn', () => {
  it("is the ids of the project's chats", () => {
    expect([...chatIdsIn(list, N, all)].sort()).toEqual(['d'])
  })
})

describe('work counts', () => {
  it('projectWork counts each project, and chats in none under NO_PROJECT', () => {
    const w = projectWork(list, all, { b: 1 })
    expect(w.w).toEqual({ running: 2, waiting: 1, unread: 0 }) // a and r run, b waits
    expect(w.n).toEqual({ running: 0, waiting: 0, unread: 0 })
    expect(w[NO_PROJECT]).toEqual({ running: 0, waiting: 0, unread: 1 })
  })
  it('elsewhereWork counts what is not in the chosen project, and nothing under All', () => {
    expect(elsewhereWork(list, N, all, { b: 1 })).toEqual({ running: 2, waiting: 1, unread: 1 })
    expect(elsewhereWork(list, W, all, { b: 1 })).toEqual({ running: 0, waiting: 0, unread: 1 })
    expect(elsewhereWork(list, null, all, { b: 1 })).toEqual({ running: 0, waiting: 0, unread: 0 })
  })
  it('a chat waiting on the user is not running, and a running chat is not unread', () => {
    expect(chatWork({ ...a, inFlight: true }, { a: 1 })).toEqual({ running: 0, waiting: 1, unread: 0 })
    expect(chatWork({ ...a, replyAt: 5, seenAt: 1 }, {})).toEqual({ running: 1, waiting: 0, unread: 0 })
  })
  it('sumWork adds the counts up', () => {
    const list = [
      { running: 1, waiting: 0, unread: 1 },
      { running: 2, waiting: 1, unread: 1 }
    ]
    expect(sumWork(list)).toEqual({ running: 3, waiting: 1, unread: 2 })
    expect(sumWork([])).toEqual({ running: 0, waiting: 0, unread: 0 })
  })
  it('markOf orders waiting > running > unread', () => {
    expect(markOf({ running: 2, waiting: 1, unread: 3 })).toBe('waiting')
    expect(markOf({ running: 2, waiting: 0, unread: 1 })).toBe('running')
    expect(markOf({ running: 0, waiting: 0, unread: 1 })).toBe('unread')
    expect(markOf({ running: 0, waiting: 0, unread: 0 })).toBeNull()
  })
  it('workLine and switcherMark words', () => {
    expect(workLine({ running: 3, waiting: 1, unread: 0 })).toBe('3 running · 1 waiting')
    expect(workLine({ running: 0, waiting: 2, unread: 5 })).toBe('2 waiting')
    expect(workLine({ running: 0, waiting: 0, unread: 5 })).toBe('')
    expect(switcherMark({ running: 2, waiting: 0, unread: 0 })).toEqual({ kind: 'running', label: '2 elsewhere' })
    expect(switcherMark({ running: 2, waiting: 1, unread: 0 })).toEqual({ kind: 'waiting', label: '1 waiting elsewhere' })
    expect(switcherMark({ running: 0, waiting: 0, unread: 4 })).toBeNull()
  })
  it("workByAgent counts each agent's own chats and rooms where it is at work, in one pass", () => {
    const work = workByAgent(list, {})
    expect(work.get('developer')?.running).toBe(2) // a and r
    expect(work.get('tester')?.running ?? 0).toBe(0) // in the room, not at work
    expect(workByAgent(list, { b: 1 }).get('developer')?.waiting).toBe(1)
    expect(work.get('writer')).toEqual({ running: 0, waiting: 0, unread: 1 })
  })
})

describe('chosenProject', () => {
  it('falls back to All for a removed project and before the list loads', () => {
    expect(chosenProject('w', all, true)).toBe(W)
    expect(chosenProject('gone', all, true)).toBeNull()
    expect(chosenProject(null, all, true)).toBeNull()
    expect(chosenProject('w', [], false)).toBeNull()
  })
})

const trees: ProjectWorktree[] = [
  { repo: WREPO, path: 'C:\\r\\Workiom', branch: 'master', main: true },
  { repo: WREPO, path: 'C:\\r\\Workiom-6110', branch: '6110-export', main: false },
  { repo: WREPO, path: 'C:\\r\\Workiom\\.claude\\worktrees\\x', branch: 'x', main: false },
  { repo: WREPO, path: 'C:\\r\\Workiom-detached', branch: null, main: false }
]

describe('branchOf', () => {
  it("takes the deepest worktree holding the folder, then the chat's own worktree branch", () => {
    expect(branchOf({ cwd: 'c:\\r\\workiom-6110\\src' }, trees)).toBe('6110-export')
    expect(branchOf({ cwd: 'C:\\r\\Workiom\\.claude\\worktrees\\x' }, trees)).toBe('x')
    expect(branchOf({ cwd: '/elsewhere', worktree: { branch: 'zumibot/a' } as ChatWorktree }, trees)).toBe('zumibot/a')
    expect(branchOf({ cwd: '/elsewhere' }, trees)).toBeNull()
  })
  it('a detached worktree falls through to the chat worktree branch', () => {
    expect(branchOf({ cwd: 'C:\\r\\Workiom-detached' }, trees)).toBeNull()
    expect(branchOf({ cwd: 'C:\\r\\Workiom-detached', worktree: { branch: 'zumibot/d' } as ChatWorktree }, trees)).toBe('zumibot/d')
  })
})

describe('startFolder', () => {
  it("is the first repo's main worktree, else its folder above .git, else the first folder", () => {
    expect(startFolder(W, trees)).toBe('C:\\r\\Workiom')
    expect(startFolder(W, [])).toBe('c:\\r\\workiom')
    expect(startFolder(N, [])).toBe('/home/a/notes')
    expect(startFolder({ ...N, folders: [] }, [])).toBeNull()
    expect(startFolder({ ...W, repos: ['C:\\R\\Workiom\\.git'] }, [])).toBe('C:\\R\\Workiom') // as picked, before the list loads
  })
})

describe('folderInProject', () => {
  it("holds the project's checkouts and folders, in any case, and below them", () => {
    expect(folderInProject('C:\\r\\Workiom-6110\\src', W, trees)).toBe(true)
    expect(folderInProject('c:/r/workiom', W, [])).toBe(true) // the main checkout, before the worktree list loads
    expect(folderInProject('/home/a/notes/x', N, [])).toBe(true)
  })
  it("leaves out another project's folder and a sibling with the same prefix", () => {
    expect(folderInProject('/home/a/notes', W, trees)).toBe(false)
    expect(folderInProject('C:\\r\\WorkiomX', W, trees)).toBe(false)
  })
})

describe('projectFolderRows', () => {
  it('lists the main worktree first, then the rest in git order', () => {
    const rows = projectFolderRows([trees[1]!, trees[0]!, trees[2]!])
    expect(rows.map((x) => x.cwd)).toEqual(['C:\\r\\Workiom', 'C:\\r\\Workiom-6110', 'C:\\r\\Workiom\\.claude\\worktrees\\x'])
    expect(rows[0]).toEqual({ cwd: 'C:\\r\\Workiom', branch: 'master', main: true })
  })
})

describe('boardInProject', () => {
  const card = (id: string, o: Partial<TodoItem>): TodoItem =>
    ({ id, text: id, from: { chatId: null, turn: '', itemId: null, label: '', at: 1 }, ...o }) as TodoItem
  const made = card('made', { from: { chatId: 'a', turn: '', itemId: null, label: '', at: 1 } })
  const handed = card('handed', { task: { agent: 'developer', chatId: 'b', at: 1, review: null } })
  const other = card('other', { from: { chatId: 'e', turn: '', itemId: null, label: '', at: 1 } })
  const loose = card('loose', {})
  it('keeps cards made in or handed to a project chat; cards with no chat go', () => {
    const board = { open: [made, other, loose], done: [handed], rev: 3 }
    const out = boardInProject(board, new Set(['a', 'b']))
    expect(out.open.map((x) => x.id)).toEqual(['made'])
    expect(out.done.map((x) => x.id)).toEqual(['handed'])
    expect(out.rev).toBe(3)
  })
})
