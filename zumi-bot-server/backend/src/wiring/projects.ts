import type { Project } from '@zumibot/shared/projects'
import type { ChatPush } from '@zumibot/shared/types'
import type { Git } from '../core/git/git'
import { ProjectStore } from '../core/projects/projectStore'
import { makeRepoLookup } from '../core/projects/repoLookup'
import { RepoStamper } from '../core/projects/repoStamper'
import type { ChatStore } from '../core/store/chatStore'
import type { WiringContext } from './context'

export interface ProjectsNeeds {
  chats: ChatStore
  git: Git
  push(p: ChatPush): void
}

/** Projects (projects.md): the list, each chat's repo, and the stamper that fills it. Its backfill starts after listen. */
export function wireProjects(ctx: Pick<WiringContext, 'dataDir' | 'broadcast'>, needs: ProjectsNeeds) {
  const projects = new ProjectStore(ctx.dataDir)
  const repos = makeRepoLookup(needs.git)
  const stamper = new RepoStamper({
    list: () => needs.chats.list(),
    patchManyInPlace: (patches) => needs.chats.patchManyInPlace(patches),
    repoOf: (dir) => repos.repoOf(dir),
    push: (meta) => needs.push({ chatId: meta.id, kind: 'meta', meta })
  })
  // Every path that makes a chat (routines, asks, forks, voice, ...) goes through the store.
  needs.chats.setCreatedListener((meta) => stamper.note(meta))
  const projectsChanged = (list: Project[]): void => ctx.broadcast({ event: 'projects:changed', payload: list })
  return { projects, repos, stamper, projectsChanged }
}
