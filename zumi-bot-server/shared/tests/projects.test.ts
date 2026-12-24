import { describe, expect, it } from 'vitest'
import {
  inProject,
  isUnder,
  parseProjectInput,
  parseProjects,
  pathKey,
  placedIn,
  repoMainFolder,
  type Project
} from '@zumibot/shared/projects'
import type { ChatWorktree } from '@zumibot/shared/types'

describe('pathKey', () => {
  it('folds Windows paths: separators, case, trailing slash', () => {
    expect(pathKey('C:/Users/A/Repo/')).toBe('c:\\users\\a\\repo')
    expect(pathKey('c:\\USERS\\a\\repo')).toBe('c:\\users\\a\\repo')
    expect(pathKey('C:\\')).toBe('c:\\')
    expect(pathKey('C:/')).toBe('c:\\')
    expect(pathKey('\\\\host\\Share\\x\\')).toBe('\\\\host\\share\\x')
  })
  it('keeps POSIX case and drops only a trailing slash', () => {
    expect(pathKey('/home/A/Repo/')).toBe('/home/A/Repo')
    expect(pathKey('/')).toBe('/')
  })
})

describe('isUnder', () => {
  it('matches the folder and folders below it, never a sibling with the same prefix', () => {
    expect(isUnder('c:\\a\\b', 'c:\\a')).toBe(true)
    expect(isUnder('c:\\a', 'c:\\a')).toBe(true)
    expect(isUnder('c:\\ab', 'c:\\a')).toBe(false)
    expect(isUnder('/a/b', '/')).toBe(true)
    expect(isUnder('c:\\a', 'c:\\')).toBe(true)
    expect(isUnder('/ab', '/a')).toBe(false)
  })
})

const W: Project = { id: 'w', name: 'Workiom', repos: ['c:\\r\\workiom\\.git'], folders: [] }
const N: Project = { id: 'n', name: 'Notes', repos: [], folders: ['/home/a/notes'] }
const all = [W, N]

describe('inProject', () => {
  it('a chat whose repo is listed is in, in any worktree folder', () => {
    expect(inProject({ cwd: 'C:\\r\\Workiom-6110', repo: 'c:\\r\\workiom\\.git' }, 'w', all)).toBe(true)
    expect(inProject({ cwd: 'C:\\r\\Other', repo: 'c:\\r\\other\\.git' }, 'w', all)).toBe(false)
  })
  it('a plain folder holds the chats in it and below it, by worktree.folder first', () => {
    expect(inProject({ cwd: '/home/a/notes/x', repo: '' }, 'n', all)).toBe(true)
    expect(inProject({ cwd: '/home/a/notes', repo: '' }, 'n', all)).toBe(true)
    expect(inProject({ cwd: '/home/a/notesy', repo: '' }, 'n', all)).toBe(false)
    expect(inProject({ cwd: '/tmp/wt', repo: '', worktree: { folder: '/home/a/notes' } as ChatWorktree }, 'n', all)).toBe(true)
  })
  it('a stamp counts only when no project holds the chat by place', () => {
    expect(inProject({ cwd: '/z/zumibot/cache/2026-12-24-ab12cd34', repo: '', project: 'w' }, 'w', all)).toBe(true)
    expect(inProject({ cwd: 'c:\\r\\workiom', repo: 'c:\\r\\workiom\\.git', project: 'n' }, 'n', all)).toBe(false)
    expect(inProject({ cwd: 'c:\\r\\workiom', repo: 'c:\\r\\workiom\\.git', project: 'n' }, 'w', all)).toBe(true)
  })
  it('a stamp naming a removed project matches nothing; website chats are in no project', () => {
    expect(all.some((p) => inProject({ cwd: '/x', repo: '', project: 'gone' }, p.id, all))).toBe(false)
    expect(inProject({ cwd: 'c:\\r\\workiom', repo: 'c:\\r\\workiom\\.git', embed: { embedId: 'e', visitorId: 'v' } }, 'w', all)).toBe(
      false
    )
  })
  it('an unknown project id holds nothing', () => {
    expect(inProject({ cwd: 'c:\\r\\workiom', repo: 'c:\\r\\workiom\\.git' }, 'gone', all)).toBe(false)
  })
})

describe('placedIn', () => {
  it('reads the repo and the folder, never the stamp', () => {
    expect(placedIn({ cwd: '/x', repo: '' }, W)).toBe(false)
    expect(placedIn({ cwd: 'C:/R/Workiom', repo: 'c:\\r\\workiom\\.git' }, W)).toBe(true)
    expect(placedIn({ cwd: 'C:/Home/A/Notes/x' }, { ...N, folders: ['c:\\home\\a\\notes'] })).toBe(true)
  })
  it('matches places kept in their own case', () => {
    expect(placedIn({ cwd: 'c:\\r\\workiom', repo: 'c:\\r\\workiom\\.git' }, { ...W, repos: ['C:\\R\\Workiom\\.git'] })).toBe(true)
    expect(placedIn({ cwd: 'c:/home/a/notes/x' }, { ...N, folders: ['C:\\Home\\A\\Notes'] })).toBe(true)
  })
})

describe('repoMainFolder', () => {
  it('is the folder above a .git dir, and none for a bare repo', () => {
    expect(repoMainFolder('c:\\r\\workiom\\.git')).toBe('c:\\r\\workiom')
    expect(repoMainFolder('/home/a/r/.git')).toBe('/home/a/r')
    expect(repoMainFolder('/srv/x.git')).toBeNull()
  })
})

describe('parseProjectInput', () => {
  it("trims the name and dedups places, keeping the first spelling's case for display", () => {
    expect(parseProjectInput({ name: ' W ', repos: ['C:/r/W/.git/', 'c:\\r\\w\\.git'], folders: ['D:/'] })).toEqual({
      name: 'W',
      repos: ['C:\\r\\W\\.git'],
      folders: ['D:\\']
    })
    expect(parseProjectInput({ name: 'W', repos: ['/Home/A/R/.git/'], folders: ['/'] })).toEqual({
      name: 'W',
      repos: ['/Home/A/R/.git'],
      folders: ['/']
    })
    expect(parseProjectInput({ name: ' W ', repos: ['C:/r/W/.git', 'c:\\r\\w\\.git'], folders: [] })).toEqual({
      name: 'W',
      repos: ['C:\\r\\W\\.git'],
      folders: []
    })
    expect(parseProjectInput({ id: 'abc-1', name: 'W', repos: [], folders: ['/a/'] })).toEqual({
      id: 'abc-1',
      name: 'W',
      repos: [],
      folders: ['/a']
    })
  })
  it('refuses what breaks the caps or the shape', () => {
    expect(parseProjectInput({ name: '', repos: [], folders: [] })).toBeNull()
    expect(parseProjectInput({ name: 'x'.repeat(61), repos: [], folders: [] })).toBeNull()
    expect(parseProjectInput({ name: 'W', repos: Array.from({ length: 21 }, (_, i) => `/r${i}`), folders: [] })).toBeNull()
    expect(parseProjectInput({ id: 'bad id', name: 'W', repos: [], folders: [] })).toBeNull()
    expect(parseProjectInput({ name: 'W', repos: ['relative/path'], folders: [] })).toBeNull()
    expect(parseProjectInput({ name: 'W', repos: [1], folders: [] })).toBeNull()
    expect(parseProjectInput(null)).toBeNull()
  })
})

it('parseProjects drops bad entries and keeps the rest', () => {
  expect(parseProjects({ v: 1, projects: [W, { id: 'x' }, N] })).toEqual([W, N])
  expect(parseProjects({ v: 1, projects: [W, { ...N, id: 'w' }] })).toEqual([W])
  expect(parseProjects('nope')).toEqual([])
})
