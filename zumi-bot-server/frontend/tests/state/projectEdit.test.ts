import { describe, expect, it } from 'vitest'
import type { Project, ResolvedFolder } from '@zumibot/shared/projects'
import { addPlace, newProjectInput, removePlace } from '../../src/state/projectEdit'

const W: Project = { id: 'w', name: 'Workiom', repos: ['c:\\r\\workiom\\.git'], folders: ['/home/a/notes'] }
const repo = (key: string, name: string): ResolvedFolder => ({ kind: 'repo', key, name })
const folder = (key: string, name: string): ResolvedFolder => ({ kind: 'folder', key, name })

describe('projectEdit', () => {
  it('addPlace keeps the id, and puts a repo in repos and a folder in folders', () => {
    expect(addPlace(W, repo('c:\\r\\web\\.git', 'web'))).toEqual({
      id: 'w',
      name: 'Workiom',
      repos: ['c:\\r\\workiom\\.git', 'c:\\r\\web\\.git'],
      folders: ['/home/a/notes']
    })
    expect(addPlace(W, folder('/home/a/docs', 'docs')).folders).toEqual(['/home/a/notes', '/home/a/docs'])
  })
  it('addPlace leaves a place already listed as it is', () => {
    expect(addPlace(W, repo('c:\\r\\workiom\\.git', 'workiom'))).toEqual({ id: 'w', name: W.name, repos: W.repos, folders: W.folders })
    expect(addPlace(W, folder('/home/a/notes', 'notes')).folders).toEqual(['/home/a/notes'])
  })
  it('addPlace knows a place picked again in another case', () => {
    const cased = { ...W, repos: ['C:\\R\\Workiom\\.git'], folders: ['C:\\Notes'] }
    expect(addPlace(cased, repo('c:\\r\\workiom\\.git', 'workiom')).repos).toEqual(['C:\\R\\Workiom\\.git'])
    expect(addPlace(cased, folder('c:/notes', 'notes')).folders).toEqual(['C:\\Notes'])
  })
  it('removePlace drops the key from either list', () => {
    expect(removePlace(W, 'c:\\r\\workiom\\.git')).toEqual({ id: 'w', name: 'Workiom', repos: [], folders: ['/home/a/notes'] })
    expect(removePlace(W, '/home/a/notes').folders).toEqual([])
  })
  it('newProjectInput names the project after the folder', () => {
    expect(newProjectInput(repo('c:\\r\\workiom\\.git', 'Workiom'))).toEqual({
      name: 'Workiom',
      repos: ['c:\\r\\workiom\\.git'],
      folders: []
    })
    expect(newProjectInput(folder('/home/a/notes', 'notes'))).toEqual({ name: 'notes', repos: [], folders: ['/home/a/notes'] })
  })
})
