# Projects: one repo's chats in one view

Status: agreed with the user on 2026-12-24. The sidebar look was picked from a mockup; the work-signals look follows a second mockup the user had not reviewed yet.

## Intent

The user works on one product (Workiom) across many git worktrees, one per task, and today opens a VS Code window per
worktree to follow each task's Claude Code chat to the end. Those windows eat RAM. About 95% of what happens in them is
the Claude Code chat; the rest is reading a diff. ZumiBot already does both (a chat runs in any folder, the Changes
panel shows the diff), so what is missing is **organization**: one place that shows a project's chats, and only them,
across all its worktrees.

A **project** is a named filter over the sidebar (and the views that list chats). Pick "Workiom" and the sidebar shows
the same agents in the same order, each with only its Workiom chats and rooms. Pick "All" and it is today's sidebar.

## Goals

- A chat joins a project by itself, from its folder's git repo. A worktree made anywhere, by anyone (ZumiBot,
  `/wk-prepare-task`, a plain `git worktree add`), counts, because every worktree of a repo shares one git common dir.
- Switching projects is one click and changes nothing but what is shown.
- A new chat started inside a project starts in that project's folder.

## Non-goals

- Shared context or memory per project (project notes, project-scoped recall or memory). Raised and set aside by the
  user for now.
- Making worktrees or replacing `/wk-prepare-task`. Worktree creation stays as it is.
- Editor features (editing files by hand, debugging).
- Per-project settings (default agent, model, routines).
- Projects across servers: each server has its own list.

## Anti-goals

- Having to tag chats by hand to keep the view right.
- A chat that can't be found: every chat is always reachable under **All**.
- A slower sidebar: filtering is a lookup on a field already in the chat's meta, never a git call per render.

## Approaches considered

1. **By repo, worked out by the server (picked).** When a chat is made, the server asks git for the folder's common
   dir and stores it on the chat. A project lists repos (and, for non-git work, plain folders). Every worktree of the
   repo joins on its own. Cost: one new meta field and a one-time pass over older chats.
2. **By path only, in the browser.** A chat belongs when its folder is under one of the project's folders. No server
   change, but a worktree outside the repo's folder (`repos/Workiom-6110` beside `repos/Workiom`) is missed unless
   added by hand, which is the manual work this feature removes.
3. **By hand** ("Move to project" in the chat menu). Full control, one extra step per task. Not the main path.

The existing sidebar **Sections** were not reused: they group agents, while a project cuts across every agent's chats.

## Design

### Membership

- `ChatMeta.repo?: string`: the resolved git common dir of the chat's folder (`git rev-parse --git-common-dir`,
  made absolute against `cwd`, `realpath`, lower-cased on Windows like `profileKey`). The same rule
  `core/git/changes.ts` already uses. An empty string means "checked, not a repo", so no git call repeats for it.
- Set when a chat or room is made (after any worktree is created), on every engine. A chat's folder never changes,
  so the field is never recomputed, and it survives the worktree folder being removed on archive.
- Older chats without the field get it from a background pass at server start (bounded concurrency, git's 5 s
  timeout, a missing folder or a git failure leaves the field absent so a later start tries again). Each filled chat
  is pushed so open tabs re-filter.
- A chat is in project P when `chat.repo` is one of P's repos, or its folder (`worktree.folder ?? cwd`) is one of P's
  plain folders or below one. Rooms follow the same rule through their `cwd`.
- **A chat with no repo stays in the project it was started from** (the user's choice). A chat or room made while a
  project is chosen, in a folder that matches none of the project's repos or folders (a Fresh folder for a general
  question, the built-in agent), gets `ChatMeta.project?: string` (the project's id), set once at creation. It is in
  that project from then on. Made under **All**, it gets no stamp. The stamp counts only when the repo/folder rule finds
  no project, so a repo chat is never pulled out of its repo's project. A removed project's stamp matches nothing, so
  the chat shows under All only.
- Outside every project: website visitor chats, and no-repo chats made under All.
- Membership comes from the chat's own folder only. A chat whose agent `cd`s into a Workiom worktree from a scratch or
  unrelated folder stays outside the project (shown under All); following the agent's tool calls would break "set
  once, no git per render". A chat started in the repo's main folder that then works in a worktree (for example by
  running `/wk-prepare-task` there) is in the project, since both share the repo. (My call.)

### The project list

- A server-side list: `{ id, name, repos: string[], folders: string[] }[]`, in its own small store (`projects.json`,
  0600, `writeFileAtomic`), with `projects:list`, `projects:save`, `projects:remove` and a `projects:changed` event.
  Backed up and restored, but **not carried by sync** (`PULL_EXCLUDES` and the push side): repo paths are per
  machine, so a Windows path would match nothing on the VPS. (My call. Store shape and file are the builder's call.)
- **New project…**: pick a folder (the desktop's system dialog or the in-app picker). The server resolves its repo;
  the name defaults to the repo's folder name. A folder outside git becomes a plain folder entry. A project can hold
  more than one repo or folder (edit, rename, remove in the same dialog).
- Removing a project removes only the filter; no chat changes.

### The switcher and the sidebar

Chosen by the user from two mockups: inside a project, an agent's chats are **one flat list with the branch on each
row**, not a folder header per worktree (every header would be a worktree of the same repo, mostly holding one chat).

```
[ Workiom  ◌ 1 elsewhere ▾ ]        ← switcher at the top of the sidebar
 ▾ developer (working ring)
     Fix slow export for tenant 412   [6110-export]  ◌
     Webhook retries                  [6098-webhook] waiting
     Card filter by owner             [6125-filter]  ●
     Ask about migrations             [master]
 ▸ reviewer  ◌ 2                     ← folded, two of its chats running
 ▸ taim      waiting                 ← folded, waiting on the user
 ▸ abo-saied                         ← no Workiom chats: still listed, so a chat can be started
 ▸ Rooms ◌
```

- Inside a project, folder headers are dropped for the project's chats; each row carries a branch chip (the chat's
  branch, from `worktree.branch` or the last git status read; a non-repo chat has none). Rows keep today's marks
  (running spinner, waiting, unread dot, terminal mark). Under **All** the sidebar is unchanged.
- The menu lists **All**, each project, then **New project…** and **Edit projects…**.

### Work signals (the user's main ask)

Anything running must be visible however the view is set: in a project that is not the chosen one, and in an agent,
section or Rooms list that is folded. The marks reuse today's ones; the order when several apply is
**waiting on the user > running > unread**.

- **Switcher, closed**: when chats in *other* projects (or outside every project) are running or waiting, the button
  shows the spinner and `N elsewhere` (or the waiting badge), so work elsewhere is seen without opening the menu.
- **Switcher menu**: each project row shows its state: spinner with the running count, the waiting badge, or the unread
  dot, plus a short line (`3 running · 1 waiting`). **All** shows the total running count.
- **Agent row**: the working ring on the agent's icon (today's `agentIsWorking`) counts only the chosen project's chats.
  Folded, the row also shows the spinner with the count of its running chats, or the waiting badge (today a folded
  agent shows only unread and approval marks).
- **Folded section and folded Rooms**: the same spinner when anything inside runs, beside today's approval and unread
  marks.
- Running is a turn in flight (`inFlight`) not waiting on an approval; waiting is a pending approval, question or plan
  card (`pendingByChat`). Both come from data every tab already has, so no new RPC.
- The chosen project is per device (localStorage, like folded folders). A chosen project that was removed falls back
  to All.
- Inside a project: every agent stays listed, in the user's order and sections; each agent's chats and the rooms are
  only the project's; Pinned shows only the project's pins; the Website section is hidden. Search searches within the
  project.
- The rail's unread count and notifications stay global, so work elsewhere is never missed (see Work signals).
- **The open chat always shows**, even when it is outside the chosen project (a notification click, a `#` link, a fork
  or Continue with… into another folder, a new chat in a folder outside the project). It is listed in its usual place
  with a small "Not in <project>" mark, the way the sidebar already keeps the open chat in sight in a folded folder,
  and it leaves the list once another chat is opened. The view never switches project by itself. (My call.)

### Other views that follow the project

- **Mission Control**: only the project's running chats and rooms.
- **Task board**: only cards whose `from.chatId` (or linked task chat) is in the project; cards with no chat show
  under All only.
- **Message search** and the **#** reference list: within the project.
- **Inbox**: stays global (it is "what waits on me"). Builder's call if a filter fits naturally later.

### Starting a chat inside a project

- The new-chat screen picks the project's first repo (its main worktree) or first folder, instead of no folder.
- The folder menu lists the project's worktrees (`git worktree list --porcelain` on the repo) first, so a chat can
  start straight in a task's worktree. The worktree toggle behaves as today.

## Constraints

- No git call while rendering; filtering reads `chat.repo` and paths only.
- Git calls use the existing `makeGit` wrapper (`execFile`, no shell, timeouts, `--no-optional-locks` where a status is
  read).
- New RPCs touch the three usual places (`ZumiBotApi`, the area's handler, `net/api.ts`). Logic stays in pure
  `shared/src` or `frontend/src/state` modules so it can be unit tested.
- Docs: a new `docs/architecture/projects.md`, its line in CLAUDE.md's index, `data.md` for the new file, and the user
  docs page in `zumi-bot-docs/`.

## Left to the builder

- The store's exact file and schema version; the backfill's concurrency; how the switcher looks in the Studio theme
  and on a phone.
- Whether the project list lives beside the sidebar layout or in its own store, as long as an older tab's save
  can't wipe it (the `keepPinned` lesson).
