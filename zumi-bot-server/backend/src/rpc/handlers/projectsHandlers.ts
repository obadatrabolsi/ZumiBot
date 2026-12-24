import { basename, dirname, resolve } from 'node:path'
import { parseProjectInput, type ResolvedFolder } from '@zumibot/shared/projects'
import { isDir, str } from '../args'
import type { AreaHandlers, HandlerDeps } from './deps'

export type ProjectsHandlerDeps = Pick<HandlerDeps, 'projects'>

/** A repo is named after its own checkout (`Workiom/.git` → Workiom), whichever worktree was picked. */
const repoName = (common: string): string =>
  basename(common) === '.git' ? basename(dirname(common)) : basename(common).replace(/\.git$/, '') || basename(common)

/** The projects:* RPC methods (projects.md). */
export function createProjectsHandlers(d: ProjectsHandlerDeps): AreaHandlers {
  const need = (): NonNullable<HandlerDeps['projects']> => {
    if (!d.projects) throw new Error('Projects are not available')
    return d.projects
  }
  return {
    'projects:list': () => need().store.list(),
    'projects:save': async (v) => {
      const input = parseProjectInput(v)
      if (!input) throw new TypeError('project must be a project')
      const p = need()
      const saved = await p.store.save(input)
      p.changed(await p.store.list())
      return saved
    },
    'projects:remove': async (id) => {
      const p = need()
      const list = await p.store.remove(str(id, 'id'))
      p.changed(list)
      return list
    },
    'projects:resolve': async (path): Promise<ResolvedFolder> => {
      const dir = resolve(str(path, 'path'))
      const name = basename(dir) || dir
      if (!(await isDir(dir))) throw new Error(`Folder not found: ${name}`)
      const common = await need().repos.commonDir(dir)
      if (common === null) throw new Error(`Git could not read ${name}`)
      // Native case for the dialog and a new chat's folder; projects compare places through pathKey.
      if (common === '') return { kind: 'folder', key: dir, name }
      return { kind: 'repo', key: common, name: repoName(common) }
    },
    'projects:worktrees': async (id) => {
      const p = need()
      const want = str(id, 'id')
      const project = (await p.store.list()).find((q) => q.id === want)
      return project ? p.worktrees(project) : []
    }
  }
}
