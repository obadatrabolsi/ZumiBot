# Projects

A project is a named filter over the sidebar: one or more git repos and plain folders. Choosing one in the switcher at the top of the sidebar shows only the chats and rooms that belong to it; **All chats** shows everything, as before. Chats never move or change when a project is made, edited or removed. Design: [spec](../superpowers/specs/2026-12-23-projects-design.md), [plan](../superpowers/plans/2026-12-24-projects.md).

## Code

- `shared/src/projects.ts` (pure, the frontend imports it): `Project`, `ProjectInput`, `ProjectWorktree`, `ResolvedFolder`, the caps (`PROJECTS_MAX` 50, `PROJECT_PLACES_MAX` 20, `PROJECT_NAME_MAX` 60, `PROJECT_PATH_MAX` 4096, `PROJECT_ID_RE`), `pathKey` (Windows paths: `\`, lower case, no trailing slash; POSIX keeps case), `isUnder`, `parseProjectInput`, `parseProjects`, `placedIn`, `inProject`, `repoMainFolder`.
- `backend/src/core/projects/`: `repoLookup.ts` (`makeRepoLookup(git)`: `commonDir`, `repoOf`), `projectStore.ts` (`ProjectStore`), `repoStamper.ts` (`RepoStamper`), `projectWorktrees.ts` (`listProjectWorktrees`). Wired in `wiring/projects.ts`; handlers in `rpc/handlers/projectsHandlers.ts`.
- `frontend/src/state/projectView.ts` (pure: the view's filters and work counts), `state/projectsStore.ts` + `useProjects.ts` (the list), `state/projectChoice.ts` (the chosen id), `state/projectEdit.ts` (the dialog's edits), `net/useProjectWorktrees.ts`, `components/ProjectSwitcher.tsx`, `components/ProjectsDialog.tsx`, `styles/projects.css`.

## Membership

- `ChatMeta.repo?: string` is the `pathKey` of the chat folder's resolved git common dir (`git rev-parse --git-common-dir`, made absolute and `realpath`ed), so the main checkout and every worktree of one repo share it. `''` means "looked, not a repo" (a scratch folder is `''` without asking git). Absent means not looked up yet.
- A chat is in project P when `repo` is one of P's `repos`, or its folder (`sidebarFolder`: `worktree.folder ?? cwd`) is one of P's `folders` or below one (`placedIn`). Rooms follow the same rule through their `cwd`.
- `ChatMeta.project?: string`: a chat or room made while a project is chosen, in a folder no project holds by place (a fresh folder, the built-in agent), gets the project's id at creation (`chats:create`'s and `chats:createGroup`'s last argument). The stamp counts only when no project holds the chat by place, so a repo's chat is never pulled out of its repo's project. A removed project's stamp matches nothing.
- Outside every project: website visitor chats (`inProject` is false for `embed`), and no-repo chats made under All.
- Only the chat's own folder counts. A chat whose agent `cd`s into a project's worktree from an unrelated folder stays outside; following tool calls would need git per render. A chat started in the repo's main folder that then works in a worktree is in, since both share the repo.

## Filling `repo`

`ChatStore.setCreatedListener` hears every insert (`create`, `createGroup`: routines, asks, forks and voice included), and `RepoStamper.note(meta)` queues it ahead of the backfill's older chats, so a new chat joins its project at once. At start, `stamper.start()` backfills every chat whose `repo` is absent, 4 at a time (`BACKFILL_CONCURRENCY`), after the server listens. Each lookup has git's 5 s timeout. A timeout, a missing folder or any git failure leaves `repo` absent, so a later start tries again; a removed worktree's folder is looked up through `worktree.source`. Answers are written together, `FLUSH_BATCH` (100) at a time or after 1 s, through `ChatStore.patchManyInPlace` (one write of `chats.json`, no `updatedAt` bump), and only fill an absent field: a write per chat would hold the store queue through a long backfill. Each filled chat is pushed as a meta push so open tabs re-filter. The stamper logs only an error's name. `stop()` is the `projects` cleanup (after `search`, see `cleanupOrder.test.ts`); it resolves once a write under way has ended.

## The list

`projects.json` in the data dir: `{ v: 1, projects: [{ id, name, repos, folders }] }`, 0600, `writeFileAtomic`, one serial queue. A file that does not parse is renamed `projects.json.corrupt-<ms>` and the list starts empty; one bad entry is dropped, not the file.

RPCs (`ZumiBotApi.projects`):

- `projects:list`, `projects:save(input)` (no id: a new project; `TypeError` for a bad shape; `Too many projects (50 at most)`), `projects:remove(id)` (answers the new list). Save and remove broadcast `projects:changed` with the whole list.
- `projects:resolve(path)`: a picked folder read as `{ kind: 'repo', key, name }` (key: the common dir) or `{ kind: 'folder', key, name }`, the key in its native case. A project keeps its places as picked (`parseProjectInput` only fixes separators and drops a repeat by `pathKey`), so the dialog and a new chat's folder read as on disk; `placedIn` and the dialog's `addPlace` compare through `pathKey`. `Folder not found: <name>`, `Git could not read <name>`.
- `projects:worktrees(id)`: every worktree of the project's repos (`git worktree list --porcelain`, run in the common dir), paths as the OS gives them; `[]` for an unknown id. Called by `useProjectWorktrees` when the project changes, on connect, on window focus and when the project's running count drops: never while rendering.
- `chats:search(query, offset, project?)`: hits only from the project's chats when the id names a stored project.

## Sync and backup

`projects.json` names this machine's paths, so it is in `PULL_EXCLUDES` and never pushed ([Deploy and sync](deploy-and-sync.md)). `ChatMeta.repo` and `project` ride `chats.json` unchanged, and the stamper never refills a filled field, so a synced chat whose repo path differs on this machine shows under All only. Backups carry `projects.json` ([Backup](backup.md)).

## The sidebar

- **Switcher** (`ProjectSwitcher`): closed, the chosen name or **All chats**, then `switcherMark(elsewhereWork(...))`: `N waiting elsewhere` with the approval badge, else `N elsewhere` with a spinner, counting every chat outside the chosen project (none under All). The menu lists All chats (every chat's work), each project with its mark (`markOf`: waiting > running > unread, one per row) and `workLine` (`3 running · 1 waiting`), then **New project…** (pick a folder, `resolve`, save, choose it) and **Edit projects…**. The choice is this device's: `localStorage` `zumibot.project`; a removed project, or a list not loaded yet, reads as All.
- `chatWork` gives each chat one slot, as the row badge: waiting on the user, else running, else unread.
- **Inside a project** App passes `viewChats(...)` as the sidebar's chats. Every agent stays listed; its chats are one flat list (`folderKey(agent, '\nproject')`) with no folder headers. Each row shows `branchOf(chat, trees)` as a text chip (`chat-row-branch-chip`): the deepest listed worktree holding the chat's folder, else `worktree.branch`. Pinned and the agent icon's working ring read the same view, so they follow too. The Website section shows only the visitor chat that is open (`websiteInView`).
- **The open chat from outside** (opened from search, the palette, a notification) stays listed while open, its row marked `Not in <name>` (`chat-row-outside`). It leaves when another chat opens; `reusableChat` only reuses the project's own chats.
- **Folded marks, under All too**: a folded agent shows the approval badge, else a spinner and the count of its running chats and the rooms where it is at work (`workByAgent`, one pass over the chats, memoized; `agent-running`), else the unread dot on its icon. A folded section shows one mark, the same way (`section-running` for the spinner).
- **Starting a chat**: switching project clears the new chat's picked folder when it is not one of the new project's (`folderInProject`), so a draft never carries another repo in. The agent's start screen and a new room's draft begin in `startFolder(project, trees)` (the first repo's main worktree, else its folder above `.git`, else the first plain folder). The folder menu lists the project's worktrees first, under its name, with each branch (`new-chat-project-folder`), then Recent minus those.
- **Edit projects…** (`ProjectsDialog`, the shared `Dialog` frame): rename (empty restores), each place with a ✕ (a repo shown as `repoMainFolder(key)`, tagged "git repo"), **Add folder…**, and **Remove project…**, which asks in place first.

## What follows the project, what stays global

Follows: the sidebar, Mission Control (the project's chats), the task board (cards whose `from.chatId` or `task.chatId` is a project chat; cards with no chat show under All only, `boardInProject`), the sidebar's message search, and the `#` list (chats and cards). Stays global: the rail and its badges, Inbox, notifications, the command palette and its search, and a card opened by link.

## Two decisions that differ from the spec's text

1. Branch chips read the project's worktree list (`projects:worktrees`, one git call per repo on a switch, connect, focus or turn end), not "the last git status read". Most worktrees come from outside ZumiBot (for example `/wk-prepare-task`), so they have no `worktree.branch`, and a status read exists only for chats opened in this tab.
2. There is no separate Rooms list in the sidebar; rooms sit in sections, so "folded Rooms" is a folded section.

## Tests

`shared/tests/projects.test.ts` (keys, membership, parsing); backend `tests/core/projects/` (`repoLookup` and `projectWorktrees` on real git, `projectStore`, `repoStamper`), `tests/core/chatStoreCreated.test.ts`, the `projects` block of `tests/rpc/handlers.test.ts`, `handlerKeys`, `cleanupOrder`, the `projects.json` cases in `sync.test.ts` (Linux only) and `backup.test.ts`; frontend `tests/state/project{View,sStore,Choice,Edit}.test.ts` and the fallback folder in `chatsStore.test.ts`.
