# Local profiles: several Claude accounts on one computer

Status: design approved by the user on 2026-12-21. Plan: `docs/superpowers/plans/2026-12-21-local-profiles.md`.

## Intent

One person has two Claude subscriptions on one computer: a personal one for their own company's projects and a
company one for their employer's work. They work on both at the same time and want them fully apart inside ZumiBot:
each with its own Claude login, usage, chats, agents, skills, memory, vault and connectors, both running at once, with
one click to move between them.

Today one server is tied to one Claude login and one data folder, and the desktop app allows one Local server. The
only way to use a second account is to change the environment and restart, which mixes both accounts' chats in one
data folder.

## What the user gets

A **profile** is a Local server with its own Claude account folder. The desktop rail (fleet view) shows one icon per
profile, all running at once:

```
┌────┬──────────────────────────────────────────┐
│ DI │  DigiSou    (account: …@gmail.com)       │
│ WO │  chats · agents · inbox · usage          │
│  + │                                          │
└────┴──────────────────────────────────────────┘
  Ctrl+1 / Ctrl+2 switch; nothing reloads or stops
```

Adding one, in the server manager (`picker.html`):

```
Add a server
( ) A server you host      [ https://…            ]
(•) This computer
    Name                   [ Workiom              ]
    Claude account folder
      (•) ~/.claude-workiom    …@workiom.com · Workiom
      ( ) ~/.claude-personal   …@gmail.com
      ( ) Other folder…        [ Browse ]
    Port                   [ 4319 ]
                                         [ Add ]
```

## Goals

- Several Local servers in one desktop window, each started with its own Claude config folder, data folder, vault key
  and agents folder. All run at the same time.
- The existing Local server keeps working unchanged as the **default profile**: same data folder, same account
  (`~/.claude`, or the shell's own `CLAUDE_CONFIG_DIR`), nothing moved or migrated.
- Each profile's page shows its own account and usage (the Usage popover already follows `CLAUDE_CONFIG_DIR`).
- Works on Windows (native server), Linux and macOS.

## Non-goals (this version)

- Moving or copying chats, agents, skills or secrets between profiles. An agent wanted in both is copied by hand.
- A security wall. Every profile runs as the same OS user, so an agent in one profile can read files the other
  profile's work produced if pointed at them. The separation is of accounts and data, not of file access.
- Separate Codex, Gemini, Grok or Antigravity logins per profile. `CODEX_HOME`, `GROK_HOME`, `GEMINI_CLI_HOME` are left
  as the shell has them, so those logins stay shared.
- Separate git, `gh` or SSH identity per profile.
- Signing in to Claude from the app. A profile is made from a folder that is already signed in
  (`CLAUDE_CONFIG_DIR=<folder> claude`, then `/login`); the form says so.
- Profiles on a VPS server, and profiles when the Local server runs in WSL (`ZUMIBOT_LOCAL_WSL=1`). In WSL mode a
  second Local is refused with a line saying why.
- Sync for profiles: the Sync window keeps working with the default profile only.
- Coordinating computer use across profiles. Two profiles' agents can both drive the real desktop, or edit the same
  repo, at once; nothing warns across servers.

## Anti-goals

- A turn in one profile ever running on another profile's Claude login. The account is fixed by the server process's
  environment at launch; there is no per-chat or per-agent account switch.
- Any change to where the default profile's data lives, or any automatic migration.
- A server update or app update started from one profile stopping a running reply in another without the user
  agreeing.

## Constraints found in the code

- **One Local only.** `servers.ts` drops a second `local` entry on load (`hasLocal`) and `addServer` refuses it.
  `index.ts` has one `host` (`createLocalHost`), `localRec()` and `localServer()`, used in about 28 places: launch,
  busy polling, quit guard, the update hold, Sync, port retry.
- **Cookie clash.** The shell gives each Local page the secret as cookie `cb_local` on `http://127.0.0.1:<port>`
  (`index.ts`, `auth/guard.ts`). Cookies ignore the port, so a second Local's cookie replaces the first's and the first
  server stops letting its page in.
- **Paths joined from `HOME` whatever `CLAUDE_CONFIG_DIR` says** (documented in `install.md`): the agents folder
  (`config.ts:168` → `$HOME/.claude/agents`), the CLI session logs for the cost baseline (`wiring/usage.ts:31` →
  `$HOME/.claude/projects`), in isolation `wiring/isolation.ts:93,97` (`claudeHome`, `.credentials.json`) and
  `projectWiden.ts:41` (user `settings.json`), and `core/acp/readOnlySandbox.ts:123` (`$HOME/.claude.json`).
  Everything else already follows `ctx.claudeDir`.
- **The builds folder has one owner.** A Local server starts from `<userData>/server-updates`. `launchLocal` prunes
  every other `v<x.y.z>` folder at each launch, and the server itself treats the folder as its own: every start
  deletes `downloads/` and all `*.staging`, and an install deletes `v<version>` before its rename
  (`core/update/updateService.ts`). Two servers on one builds folder would break each other's installs.
- **Login variables win over a folder's login.** `launchLocal` passes the shell's whole environment to the server and
  `createRunEnv` passes it on to every `claude` run. If it holds `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` or
  `CLAUDE_CODE_OAUTH_TOKEN` (`core/claudeStatus.ts` `KEY_VARS`), the CLI uses that instead of the folder's login, so
  every profile would run on one account.
- **Older builds read `kind: 'local'` and ignore unknown fields.** An older desktop build keeps the first Local entry
  it reads and would start it on `~/.claude` and the default data folder, whatever else the entry says.
- CLI runs get the server's environment (`createRunEnv` starts from `process.env`), so a `CLAUDE_CONFIG_DIR` set on the
  server reaches every `claude` run with no change to the runner.
- The server already checks `Origin` on every upgrade and state-changing request against its own origin
  (`guard.originOk`), so one profile's page cannot drive another profile's server. This must stay.

## Approaches

1. **Profiles in the rail (picked).** Several Local servers, one per account, in the existing fleet window. Full
   separation comes from running separate server processes with separate folders, which is how the product already
   keeps servers apart. Cost: the desktop shell's one-Local assumption has to go, plus the cookie and the five
   `HOME`-joined paths. Picked because the user wants everything apart and both running at once, and this reuses the
   rail, the per-server notifications and the home Inbox as they are.
2. **A second app instance from a shortcut** (`--user-data-dir` plus environment variables). No code, but two apps,
   the cost baseline reads the wrong session logs, updates run twice, and nothing in the product knows about it. Kept
   only as a stopgap the user can run today.
3. **A separate OS user or WSL distribution per account.** A real wall, but everything is installed twice and the two
   do not share a window without more work. More than the user asked for.
4. **One server, an account per chat.** Rejected: the user wants agents, memory and secrets apart too, about 22
   backend files assume one config folder, and a chat run on the wrong account is the exact failure to avoid.

## Design

### The list (`servers.ts`, `server.json`)

The list holds two kinds of server on this computer:

- `{id, label, kind: 'local', port}`: the **default profile**, exactly today's behaviour. At most one.
- `{id, label, kind: 'profile', port, claudeDir}`: a profile. `claudeDir` is an absolute path to an existing folder.
  It is fixed at creation and cannot be edited later, because each chat's CLI session lives in that folder's
  `projects/` and `--resume` would break. Label and port stay editable.
- A profile is stored under its own `kind` on purpose: an older desktop build drops an entry whose kind it does not
  know (`parseServerChoice` returns null), so it can never start a profile as a plain Local on the wrong account. It
  loses those entries if it saves; their data stays on disk. `fleet.md` gets that sentence. In memory the shell may
  treat both kinds as "a server on this computer" wherever the code now tests `kind === 'local'`.
- Rules: no two servers on one origin (as now); no two entries with the same resolved Claude folder (the default
  profile counts as the shell's `CLAUDE_CONFIG_DIR` or `~/.claude`; compare case-insensitively on Windows);
  `MAX_SERVERS` (9) stays the only count limit.
- Picking the default folder (`~/.claude`, or the shell's `CLAUDE_CONFIG_DIR`) in the add form creates the default
  profile, not a `profile` entry. So a user who removed "This PC" and adds it back gets the default data folder and
  every old chat, and the CLI keeps reading `~/.claude.json` and, on macOS, the same Keychain entry.

### What a profile's server is started with

A pure, tested module in the shell (say `localProfile.ts`) turns an entry into the launch environment.

Default profile: the environment as today.

A `profile` entry. `<key>` is a stable name made from the account folder, not from the entry's id: the folder's base
name plus a short hash of its resolved path (lower-cased on Windows), for example `claude-workiom-3fa2c1`.

| Variable | Value |
| --- | --- |
| `CLAUDE_CONFIG_DIR` | `<claudeDir>` |
| `ZUMIBOT_DATA_DIR` | `<parent of the default data folder>/zumibot-profiles/<key>` (a sibling, never inside the default data folder) |
| `ZUMIBOT_VAULT_KEY_FILE` | `<default key folder>-<key>/vault.key` (a folder of its own with `vault` in its name, as `resolveVaultKeyFile` requires) |
| `ZUMIBOT_LOCAL_UPDATES` | `<userData>/server-updates-<key>` in a packaged app (unset in a development run, as now) |
| `ZUMIBOT_PORT` | the entry's port |
| `ZUMIBOT_AGENTS_DIR`, `ZUMIBOT_MIGRATE_FROM` | removed, so an inherited value cannot point two profiles at one folder |
| `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX` | removed, so the profile always runs on its folder's login |

Each profile gets its own `ZUMIBOT_LOCAL_SECRET`, as each launch does now.

Because the data folder follows the account folder, a profile that was removed and is added again from the same
folder gets its chats back; the one-folder-one-entry rule and the data folder's lock keep two servers off one data
folder. The default profile's environment is not filtered: it behaves as today, login variables included.

### Server changes

- The default agents folder becomes `<CLAUDE_CONFIG_DIR or $HOME/.claude>/agents`; `ZUMIBOT_AGENTS_DIR` still wins.
- `wiring/usage.ts` reads session logs from `<claudeDir>/projects`.
- `wiring/isolation.ts` and `projectWiden.ts` take the Claude folder, its `.credentials.json` and the user
  `settings.json` from `claudeDir`; `readOnlySandbox.ts` takes `.claude.json` the way `claudeConfigFile` does.
- Rule for the builder: after the change, no path in `backend/src` joins `home` with `.claude` for the user's own
  Claude folder (paths inside a container's fake home and a project's own `.claude` are not that). The Docker image's
  `CLAUDE_CONFIG_DIR=$HOME/.claude` stays a no-op. `install.md`'s "What ZumiBot requires of that path" is rewritten.
- Probed on 2026-12-21 with Claude Code 2.1.329 (`claude -p --output-format stream-json --verbose` in an empty folder,
  `CLAUDE_CONFIG_DIR` set to a temporary folder holding only `agents/zz-probe-agent.md`, no login): the `init` event
  listed `zz-probe-agent` and none of the agents in `~/.claude/agents`, and the run created `projects/` and
  `sessions/` inside the temporary folder. So the CLI reads user agents from `$CLAUDE_CONFIG_DIR/agents` and keeps
  session logs under `$CLAUDE_CONFIG_DIR/projects`.
- **Cookie.** In Local mode the server accepts `cb_local_<its port>` and, as before, `cb_local` (an older shell). The
  shell sets and removes only `cb_local_<port>`. Any other cookie the server sets in Local mode is checked for the
  same clash.

### Shell changes (`zumi-bot-desktop/src/main`)

- One `LocalHost` per Local entry, keyed by id; `connectView`, launch, the stderr prefix, the unexpected-exit page and
  port retry work per entry.
- Busy and process counts are polled per server. The quit guard, the desktop-update dialog and "Stop & Update" use the
  sum over all Local servers; stop-for-update and the update hold stop all of them and bring back those that ran.
- Removing a profile runs the existing Local guard for that server only, stops it, removes its cookie and **keeps its
  data folder**; the dialog names the folder that stays.
- Sync, and the legacy ClaudeBot migration, stay with the default profile; with no default profile, Sync is
  unavailable.
- **Server updates.** Each profile has its own builds folder (the table above), so `pickServer`, the prune, the
  failed-build fallback and the restart on exit code 75 run per entry with no change to the server's update code.
  Each profile's page offers and installs its own server update, as two separate servers do; one profile updating
  never touches another. The cost is one download per profile. Removing a profile deletes its builds folder (it is a
  cache), never its data.

### Manager and rail

- The manager's add form gets the "This computer" choice shown above. The shell lists candidate folders: `~/.claude`
  and `~/.claude-*` (and the shell's `CLAUDE_CONFIG_DIR`) that hold a signed-in account and are not already used, each
  with the account's email and organization read from that folder's `.claude.json` (`~/.claude.json` for `~/.claude`).
  "Other folder…" takes any absolute path that passes the same check. Emails appear only in this window, never in
  logs, URLs or notifications.
- A folder with no login is refused with: "No Claude login in this folder. Run `claude` with `CLAUDE_CONFIG_DIR` set
  to it and sign in, then try again."
- **Linked folders.** An account folder can hold links instead of its own folders (on the user's machine
  `~/.claude-workiom/agents`, `skills` and `projects` are junctions to `~/.claude/...`). Such a profile has its own
  login, usage, chats and secrets but shares those folders with the profile they point at. The app does not undo
  that; the form says it under the folder: "Shares agents, skills and session logs with ~/.claude (linked folders)."
  naming only the ones that are linked.
- The port is prefilled with the first free one above the highest Local port in the list.
- Each Local row in the manager shows its account folder and email under the label. The default profile's default
  label stays "This PC"; a new profile's is the typed name.
- Home, the Inbox relay and notifications behave as `fleet.md` says: the first server in the list is home and its
  Inbox also shows the other profiles' waiting items, each marked with its profile's name.

### Docs and tests

- Docs: `fleet.md`, `desktop-shell.md`, `install.md`, `data.md` (the profile data folders and key folders),
  `updates.md`, `vault.md`, `auth.md` (the cookie name) and a user page in `zumi-bot-docs`. `CHANGELOG.md` gets its
  section at release (`bump:*`), not in this work.
- Tests: `servers` (both kinds, the folder rules, old files, what an older parser keeps), the new
  profile-environment module (every row of the table, the removed variables), `localHost` per id, the guard's cookie
  names, `config` and the usage wiring for the folder rule, the manager page, a build picked and pruned per builds
  folder, and `e2e:fleet` with two Local servers on two config folders where the fake `claude` records the
  `CLAUDE_CONFIG_DIR` it was run with.

## Calls made by the designer (not decided by the user)

- Other engines' logins, git identity and Sync stay shared or default-only (see Non-goals).
- Home's Inbox keeps showing the other profile's waiting items.
- A profile's account folder cannot be changed after it is created.
- Removing a profile keeps its data on disk, and adding the same account folder again brings it back.
- Profile data lives in `zumibot-profiles/<key>` beside the default data folder, named after the account folder.
- Each profile downloads and installs its own server update.
- A profile ignores login variables in the environment (an API key, a token, the Bedrock and Vertex switches) and
  always uses its folder's login.
- Profiles are stored under their own `kind`, so an older desktop build skips them.

## Left to the builder

- Names of the new module, IPC channels and form fields; the exact wording of UI lines beyond those quoted.
- How the server learns its own port for the cookie name when the port is 0 in development.
- The exact form of `<key>`, as long as it is stable for a folder and safe as a folder name.
- The order of the work, as long as the server changes ship before or with the shell's.
