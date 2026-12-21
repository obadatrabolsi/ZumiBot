# Local Profiles Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the desktop app run several servers on this computer at once, each on its own Claude account folder with its own data, vault key, agents and server builds.

**Architecture:** A profile is one more Local server process. The shell starts each with its own environment (`CLAUDE_CONFIG_DIR`, `ZUMIBOT_DATA_DIR`, `ZUMIBOT_VAULT_KEY_FILE`, `ZUMIBOT_LOCAL_UPDATES`), so the server needs only three small changes: every path to the user's Claude folder follows `CLAUDE_CONFIG_DIR`, the Local cookie carries the port in its name, and nothing else. The rest is the shell: the list gains a `profile` kind, the single Local host becomes one host per entry, and the manager's add form picks an account folder.

**Tech Stack:** TypeScript, Node 22, Electron (shell), Vitest, plain HTML/JS pages for the manager. No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-21-local-profiles-design.md`. Read it first; this plan argues from it.

## Global Constraints

- Read before changing code: `docs/architecture/fleet.md`, `desktop-shell.md`, `updates.md` (Local mode), `install.md` ("What ZumiBot requires of that path"), `auth.md`, `wiring.md`. Each folder's `CLAUDE.md` names its docs.
- The default profile (`kind: 'local'`) must behave exactly as today: same data folder, same environment, same builds folder (`<userData>/server-updates`), no migration.
- A profile is stored as `kind: 'profile'`. Never store a profile as `kind: 'local'` with an extra field: an older desktop build would start it on the wrong account.
- A profile always runs on its folder's login: these are removed from its environment: `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN`, `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX`, `ZUMIBOT_AGENTS_DIR`, `ZUMIBOT_MIGRATE_FROM`.
- Account emails appear only in the manager window. Never in logs, URLs, notifications, `server.json` or error text sent to a server page.
- Secrets never go into logs, URLs or errors; an error names an environment variable, never its value.
- Servers listen on `127.0.0.1` only. Never add `--dangerously-skip-permissions` or `bypassPermissions`.
- No new dependency. Comments are short and say why.
- Tests run on Linux, Windows and macOS: build paths with `join`/`resolve`, never a hand-written `/home/...` compared against a joined path; read `zumi-bot-server/backend/tests/CLAUDE.md`.
- Frontend and shell pages: logic lives in pure modules with tests, not in `index.ts` or the page script.
- Each doc in `docs/architecture` stays under 16 KB.
- Do not bump the version and do not edit `CHANGELOG.md`; `bump:*` does both at release.
- Not supported, and refused with a line saying so: a `profile` entry when the Local server runs in WSL (`ZUMIBOT_LOCAL_WSL=1`).
- After each task: `npm run typecheck`, `npm run lint`, and the tests named in the task. Before the last commit: `npm test`.

## Review Focus

The spec does not say what happens in these cases, and a user will meet them. Each has a test in the task named.

1. **The account folder is gone or unreadable when a profile starts** (renamed, on an unplugged drive). Expected: that profile's view shows its error page with "The Claude account folder for <label> is missing." and the path; the shell never creates the folder (the CLI would make an empty one and run signed out); other profiles keep running. Task 5.
2. **The same folder written two ways** (`C:\Users\x\.claude-work`, `c:\users\x\.claude-work\`, a path with `..`, spaces or non-ASCII letters). Expected: one profile key and the duplicate rule sees them as one folder; on Linux and macOS case still distinguishes. Tasks 3 and 4.
3. **An account folder whose `agents`, `skills` or `projects` are links into another folder** (the user's `~/.claude-workiom` is exactly this). Expected: the add form names what is shared; nothing is changed on disk. Task 7.
4. **A broken or huge `.claude.json`, or one with no `oauthAccount`.** Expected: the folder is not offered, picking it by hand is refused with the no-login line, and nothing throws. Task 7.
5. **Login variables in mixed case on Windows** (`Anthropic_Api_Key`). Expected: removed from a profile's environment all the same, since Windows treats names without case. Task 4.

---

## File Structure

| File | Responsibility |
| --- | --- |
| `zumi-bot-server/shared/src/localCookie.ts` (new) | The Local cookie's names, shared by the server's guard and the shell. |
| `zumi-bot-server/backend/src/config.ts`, `wiring/usage.ts`, `wiring/isolation.ts`, `core/isolation/projectWiden.ts`, `core/isolation/isolationService.ts`, `core/acp/readOnlySandbox.ts` | The user's Claude folder follows `CLAUDE_CONFIG_DIR`. |
| `zumi-bot-server/backend/src/auth/guard.ts` | Accept `cb_local_<port>` and `cb_local`. |
| `zumi-bot-desktop/src/main/servers.ts` | The `profile` kind and the list rules. |
| `zumi-bot-desktop/src/main/localProfile.ts` (new) | Pure: profile key, folders and launch environment. |
| `zumi-bot-desktop/src/main/localHosts.ts` (new) | Pure: one `LocalHost` per entry id. |
| `zumi-bot-desktop/src/main/claudeAccounts.ts` (new) | Reads account folders for the manager: email, organization, linked folders. |
| `zumi-bot-desktop/src/main/index.ts` | Wiring only: per-entry launch, cookie, counts, stop paths, the manager's IPC. |
| `zumi-bot-desktop/src/preload/index.ts`, `src/pages/picker.{html,js,css}` | The add form and the rows. |
| `zumi-bot-desktop/e2e/fleet.e2e.mjs` | Two servers on this computer, two account folders. |

---

### Task 1: The server's Claude folder follows `CLAUDE_CONFIG_DIR`

**Files:**
- Modify: `zumi-bot-server/backend/src/config.ts:168`, `src/wiring/usage.ts:28-32`, `src/wiring/isolation.ts:93,97`, `src/core/isolation/projectWiden.ts:31-47`, `src/core/isolation/isolationService.ts:219`, `src/core/acp/readOnlySandbox.ts:123`, `src/app.ts` (the `wireUsage` and isolation calls, to pass `claudeDir`)
- Test: `zumi-bot-server/backend/tests/config.test.ts`, `tests/core/isolation/isolation.test.ts`, `tests/core/readOnlySandbox.test.ts`
- Docs: `docs/architecture/install.md` ("What ZumiBot requires of that path" and the Docker note at "Two details that matter"), `docs/architecture/usage.md` if it names `~/.claude/projects`

**Interfaces:**
- Produces: `Config.agentsDir` defaults to `<CLAUDE_CONFIG_DIR or $HOME/.claude>/agents`; `settingsFilesOf(cwd: string, home: string, claudeDir?: string): string[]`; `wideningRefusal(cwd: string, home: string, claudeDir?: string): Promise<string | null>`. `claudeDir` defaults to `join(home, '.claude')`.

- [ ] **Step 1: Write the failing tests**

```ts
// config.test.ts
it('puts the agents folder in CLAUDE_CONFIG_DIR when it is set', () => {
  const cfg = join(tmpdir(), 'acct-work')
  const c = loadConfig({ ...base, CLAUDE_CONFIG_DIR: cfg }, () => {})   // `base`: the env the file's other tests use
  expect(c.agentsDir).toBe(join(cfg, 'agents'))
})
it('lets ZUMIBOT_AGENTS_DIR win over CLAUDE_CONFIG_DIR', () => {
  const c = loadConfig({ ...base, CLAUDE_CONFIG_DIR: join(tmpdir(), 'acct'), ZUMIBOT_AGENTS_DIR: join(tmpdir(), 'ag') }, () => {})
  expect(c.agentsDir).toBe(join(tmpdir(), 'ag'))
})

// isolation.test.ts
it('reads the user settings from the Claude folder it is given', () => {
  const files = settingsFilesOf('/home/u/a', '/home/u', '/home/u/.claude-work')
  expect(files).toContain(join('/home/u/.claude-work', 'settings.json'))
  expect(files).toContain(join('/home/u/.claude-work', 'settings.local.json'))
  expect(files).not.toContain(join('/home/u', '.claude', 'settings.json'))
})

// readOnlySandbox.test.ts: with CLAUDE_CONFIG_DIR an absolute path in the run's env, the state folders hold that
// folder and do not hold join(home, '.claude.json'); without it they still hold join(home, '.claude.json').
```

- [ ] **Step 2: Run them and see them fail**

Run: `npx vitest run zumi-bot-server/backend/tests/config.test.ts zumi-bot-server/backend/tests/core/isolation/isolation.test.ts zumi-bot-server/backend/tests/core/readOnlySandbox.test.ts`
Expected: the four new tests fail; the rest pass.

- [ ] **Step 3: Implement**

- `config.ts`: `agentsDir: val(env, 'ZUMIBOT_AGENTS_DIR') ?? join(val(env, 'CLAUDE_CONFIG_DIR') ?? join(home, '.claude'), 'agents')`.
- `wireUsage`: take `claudeDir` from `ctx` (add it to the `Pick`), `projectsDir = join(claudeDir, 'projects')`.
- `wiring/isolation.ts`: `claudeHome: ctx.claudeDir`, credential file `join(ctx.claudeDir, '.credentials.json')`.
- `projectWiden.ts`: the last `files.push` uses `claudeDir`; the "a project at home itself is not a project" test keeps comparing with `home`. `isolationService.ts` passes its Claude folder (add it to that service's deps, fed from `ctx.claudeDir`).
- `readOnlySandbox.ts:123`: push `join(home, '.claude.json')` only when `r.env['CLAUDE_CONFIG_DIR']` is not an absolute path (the moved folder is already in `found` and holds its own `.claude.json`).

- [ ] **Step 4: Check nothing else joins the user's Claude folder from home**

Run: `rg -n "join\(home, '\.claude'|homedir\(\), '\.claude'" zumi-bot-server/backend/src`
Expected: only lines that fall back when `CLAUDE_CONFIG_DIR` is unset (`app.ts`, `config.ts`, `extensionsService.ts`, `settingsFile.ts`, `memoryStore.ts`, `projectWiden.ts`'s default) and `containerRunner.ts`'s fake home inside a container. Any other line is fixed the same way.

- [ ] **Step 5: Run the tests, typecheck, update `install.md`**

Run: `npx vitest run --project backend` then `npm run typecheck`
Expected: pass. In `install.md` replace the paragraph that says two paths are joined from `HOME` regardless: all of the user's Claude folder now follows `CLAUDE_CONFIG_DIR`, and the Docker value `CLAUDE_CONFIG_DIR=$HOME/.claude` is still right.

- [ ] **Step 6: Commit**

```bash
git add zumi-bot-server/backend docs/architecture
git commit -m "Server: the user's Claude folder follows CLAUDE_CONFIG_DIR everywhere"
```

---

### Task 2: The Local cookie carries the port

**Files:**
- Create: `zumi-bot-server/shared/src/localCookie.ts`
- Modify: `zumi-bot-server/backend/src/auth/guard.ts:19,98-103`
- Test: `zumi-bot-server/shared/tests/localCookie.test.ts`, `zumi-bot-server/backend/tests/auth/guard.test.ts`
- Docs: `docs/architecture/auth.md`

**Interfaces:**
- Produces, from `@zumibot/shared/localCookie`: `LOCAL_COOKIE = 'cb_local'`; `localCookieName(port: number): string` → `` `cb_local_${port}` ``; `localCookieNames(origin: string): string[]` → `[localCookieName(port), LOCAL_COOKIE]` for an origin with a port, `[LOCAL_COOKIE]` for `''` or an origin without one. `guard.ts` keeps exporting `LOCAL_COOKIE` (re-export).

- [ ] **Step 1: Write the failing tests**

```ts
// localCookie.test.ts
expect(localCookieName(4442)).toBe('cb_local_4442')
expect(localCookieNames('http://127.0.0.1:4442')).toEqual(['cb_local_4442', 'cb_local'])
expect(localCookieNames('')).toEqual(['cb_local'])

// guard.test.ts, describe('gate.authorize (local)'), config({ mode: 'local', localSecret: SECRET, origin: 'http://127.0.0.1:4442' })
it('accepts the secret under its own port name', …  cookie: `cb_local_4442=${SECRET}`  → true)
it('still accepts the old name, for an older shell', … cookie: `cb_local=${SECRET}` → true)
it('ignores another port\'s cookie', … cookie: `cb_local_4441=${SECRET}` → false)
it('is not locked out by another local server\'s cookie', … cookie: `cb_local=other-servers-secret-0123456789abcdef; cb_local_4442=${SECRET}` → true)
it('reads the origin when asked, not when built', … build the gate with origin '', set c.origin = 'http://127.0.0.1:4442', then cookie `cb_local_4442=${SECRET}` → true)
```

- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run zumi-bot-server/shared/tests/localCookie.test.ts zumi-bot-server/backend/tests/auth/guard.test.ts`
Expected: the new tests fail.

- [ ] **Step 3: Implement**

In `createGuard`, `candidates(req)` in Local mode gathers `parseCookieAll` for each of `localCookieNames(config.origin)`, read at each call: `config.origin` is `''` until the server listens (`app.ts:1724`). VPS mode is unchanged.

- [ ] **Step 4: Check no other cookie is set in Local mode**

Run: `rg -n "Set-Cookie|cookies\.set" zumi-bot-server/backend/src zumi-bot-desktop/src`
Expected: session and guest cookies that are set only in VPS mode or on their own paths, and the shell's one `cb_local` set (changed in Task 5). A cookie a Local server sets itself gets the port in its name the same way.

- [ ] **Step 5: Run tests, typecheck, add the two names to `auth.md`, commit**

```bash
npx vitest run --project backend --project shared && npm run typecheck
git add zumi-bot-server docs/architecture/auth.md
git commit -m "Auth: the Local cookie is named after the server's port"
```

---

### Task 3: The list knows profiles

**Files:**
- Modify: `zumi-bot-desktop/src/main/servers.ts`
- Test: `zumi-bot-desktop/tests/servers.test.ts`

**Interfaces:**
- Produces:
  - `type ServerChoice = { kind: 'local'; port: number } | { kind: 'profile'; port: number; claudeDir: string } | { kind: 'vps'; url: string }`
  - `type HereEntry = Extract<ServerEntry, { kind: 'local' | 'profile' }>`; `runsHere(c: ServerChoice): c is …` true for `local` and `profile`
  - `claudeFolderId(dir: string, platform?: NodeJS.Platform): string`: `resolve(dir)` with trailing separators gone, lower-cased on `win32` only. Two paths are the same folder exactly when their ids are equal.
  - `type ListRules = { defaultClaudeDir: string; platform?: NodeJS.Platform }`
  - `loadServerList(file, o: ParseOptions & ListRules)`, `addServer(list, c, o: ListRules & { label?: string; id?: string })`
  - `setLocalPort` accepts a `profile` entry; `serverOrigin` gives `http://127.0.0.1:<port>` for both here-kinds
  - `ManagerRow` gains `claudeDir: string | null` (the entry's for a profile, `null` otherwise) and `kind: 'local' | 'profile' | 'vps'`

- [ ] **Step 1: Write the failing tests** (in `servers.test.ts`; `D = join(tmpdir(), 'home', '.claude')`, `W = join(tmpdir(), 'home', '.claude-work')`, `rules = { defaultClaudeDir: D }`)

```ts
describe('profiles', () => {
  it('parses a profile and rejects a bad one', () => {
    expect(parseServerChoice({ kind: 'profile', port: 4442, claudeDir: W })).toEqual({ kind: 'profile', port: 4442, claudeDir: W })
    for (const bad of [{ port: 4442 }, { port: 4442, claudeDir: 'relative/dir' }, { port: 80, claudeDir: W }, { port: 4442, claudeDir: 7 }])
      expect(parseServerChoice({ kind: 'profile', ...bad })).toBeNull()
  })
  it('adds a profile beside the default server', () => {
    const one = addServer({ servers: [], selected: null }, { kind: 'local', port: 4441 }, rules) as ServerList
    const two = addServer(one, { kind: 'profile', port: 4442, claudeDir: W }, { ...rules, label: 'Workiom' }) as ServerList
    expect(two.servers.map((s) => [s.kind, s.label])).toEqual([['local', 'This PC'], ['profile', 'Workiom']])
  })
  it('refuses a second profile on the same folder, however it is written', () => {
    const l = addServer({ servers: [], selected: null }, { kind: 'profile', port: 4442, claudeDir: W }, rules) as ServerList
    expect(l.servers[0]!.label).toBe('work') // no name given: the folder's, without `.claude-`
    expect(addServer(l, { kind: 'profile', port: 4443, claudeDir: W + sep }, rules)).toEqual({ error: 'That Claude account folder is already used by work.' })
    expect(addServer(l, { kind: 'profile', port: 4443, claudeDir: join(W, '..', '.claude-work') }, rules)).toHaveProperty('error')
  })
  it('treats case as the platform does', () => {
    expect(claudeFolderId('C:\\Users\\X\\.Claude-Work', 'win32')).toBe(claudeFolderId('c:\\users\\x\\.claude-work\\', 'win32'))
    expect(claudeFolderId('/home/x/.Claude-Work', 'linux')).not.toBe(claudeFolderId('/home/x/.claude-work', 'linux'))
  })
  it('turns the default folder into the default server', () => {
    const l = addServer({ servers: [], selected: null }, { kind: 'profile', port: 4441, claudeDir: D }, rules) as ServerList
    expect(l.servers[0]).toMatchObject({ kind: 'local', port: 4441 })
    expect(addServer(l, { kind: 'profile', port: 4442, claudeDir: D }, rules)).toEqual({ error: 'Only one Local server can be added.' })
  })
  it('refuses a port another server here uses', () => {
    const l = addServer(addServer({ servers: [], selected: null }, { kind: 'local', port: 4441 }, rules) as ServerList, { kind: 'profile', port: 4442, claudeDir: W }, rules) as ServerList
    expect(setLocalPort(l, l.servers[1]!.id, 4441)).toEqual({ error: 'That server is already in the list.' })
  })
  it('saves a profile under its own kind, and loads it back', () => {
    // save, read the JSON: servers[1].kind === 'profile' and claudeDir === W; loadServerList gives the same two entries
  })
  it('drops a loaded profile that repeats a folder or names the default one', () => {
    // a v2 file with profiles on W, W + sep and D loads as one profile on W
  })
  it('gives a row its folder', () => {
    // managerRows(list).servers[1] has kind 'profile' and claudeDir W; servers[0].claudeDir is null
  })
})
```

- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run zumi-bot-desktop/tests/servers.test.ts`

- [ ] **Step 3: Implement in `servers.ts`**

`parseServerChoice` for `profile`: the port rule of `local`, `claudeDir` a string, `isAbsolute`, at most 1024 characters, no NUL. A profile's default label (`defaultLabel`) is the folder's base name without a leading `.claude-` or `.`, cut to `LABEL_MAX`, and `Profile` when that leaves nothing; `o.label` (1 to `LABEL_MAX` characters after trim) wins. The duplicate error names the label of the entry holding the folder (`'This PC'`-style label for the default). Existing callers of `loadServerList` and `addServer` pass the rules (Task 5 gives the real `defaultClaudeDir`).

- [ ] **Step 4: Run tests and typecheck; fix the callers `tsc` names**

Run: `npx vitest run zumi-bot-desktop/tests/servers.test.ts && npm run typecheck`
Expected: tests pass; typecheck fails only in `index.ts` call sites, fixed by passing `{ defaultClaudeDir: process.env['CLAUDE_CONFIG_DIR'] || join(app.getPath('home'), '.claude') }`. `index.ts` still treats only `kind === 'local'` as here: a `profile` entry cannot be added yet, since the page never sends one.

- [ ] **Step 5: Commit**

```bash
git add zumi-bot-desktop
git commit -m "Desktop: the server list has a profile kind with folder rules"
```

---

### Task 4: A profile's folders and launch environment

**Files:**
- Create: `zumi-bot-desktop/src/main/localProfile.ts`
- Test: `zumi-bot-desktop/tests/localProfile.test.ts`

**Interfaces:**
- Consumes: `HereEntry`, `claudeFolderId` (Task 3); `resolveDataDir`, `resolveVaultKeyFile` from `@zumibot/backend/config`; `LOCAL_UPDATES_ENV` from `@zumibot/shared/update`.
- Produces:
  - `profileKey(claudeDir: string, platform?: NodeJS.Platform): string`: `<slug>-<hash>`; slug is the base name lower-cased, each run of characters outside `a-z0-9` turned to `-`, leading and trailing `-` trimmed, cut to 32, `profile` when empty; hash is the first 6 hex of SHA-256 of `claudeFolderId(dir, platform)`.
  - `interface ProfilePaths { key: string; dataDir: string; vaultKeyFile: string; updatesDir: string | null }`
  - `profilePaths(o: { claudeDir: string; env: NodeJS.ProcessEnv; home: string; userData: string; packaged: boolean; platform?: NodeJS.Platform }): ProfilePaths`
  - `updatesDirOf(entry: HereEntry, o): string | null`: `<userData>/server-updates` for `local`, the profile's for `profile`, `null` when not packaged.
  - `launchEnv(entry: HereEntry, o: { env; home; userData; packaged; inWsl: boolean; legacyDir: string; platform? }): NodeJS.ProcessEnv`
  - `STRIPPED: readonly string[]`, the seven names in Global Constraints.

- [ ] **Step 1: Write the failing tests**

```ts
const home = join(tmpdir(), 'h'), userData = join(tmpdir(), 'ud'), W = join(home, '.claude-work')
const env = { HOME: home, PATH: 'x', ANTHROPIC_API_KEY: 'k', ZUMIBOT_AGENTS_DIR: 'a' }
const o = { env, home, userData, packaged: true, inWsl: false, legacyDir: join(tmpdir(), 'legacy') }

it('names a profile after its folder, the same for every spelling of it', () => {
  expect(profileKey(W)).toMatch(/^claude-work-[0-9a-f]{6}$/)
  expect(profileKey(W + sep)).toBe(profileKey(W))
  expect(profileKey('C:\\Users\\X\\.Claude-Work', 'win32')).toBe(profileKey('c:\\users\\x\\.claude-work', 'win32'))
  expect(profileKey(join(home, 'حساب العمل'))).toMatch(/^profile-[0-9a-f]{6}$/)
  expect(profileKey(join(home, 'my work  account'))).toMatch(/^my-work-account-[0-9a-f]{6}$/)
})
it('keeps a profile beside the default data, never inside it', () => {
  const p = profilePaths({ claudeDir: W, ...o })
  expect(p.dataDir).toBe(join(home, '.local', 'share', 'zumibot-profiles', p.key))
  expect(p.vaultKeyFile).toBe(join(home, '.config', `zumibot-vault-${p.key}`, 'vault.key'))
  expect(p.updatesDir).toBe(join(userData, `server-updates-${p.key}`))
  expect(() => resolveVaultKeyFile({ ZUMIBOT_VAULT_KEY_FILE: p.vaultKeyFile }, home, p.dataDir)).not.toThrow()
})
it('starts a profile on its folder and nothing inherited', () => {
  const e = launchEnv({ id: 'a1', label: 'Work', kind: 'profile', port: 4442, claudeDir: W }, o)
  const p = profilePaths({ claudeDir: W, ...o })
  expect(e).toMatchObject({ CLAUDE_CONFIG_DIR: W, ZUMIBOT_DATA_DIR: p.dataDir, ZUMIBOT_VAULT_KEY_FILE: p.vaultKeyFile, ZUMIBOT_PORT: '4442', [LOCAL_UPDATES_ENV]: p.updatesDir, NODE_ENV: 'production', PATH: 'x' })
  for (const k of STRIPPED) expect(e[k]).toBeUndefined()
})
it('removes login variables whatever their case on Windows', () => {
  const e = launchEnv({ id: 'a1', label: 'W', kind: 'profile', port: 4442, claudeDir: W }, { ...o, platform: 'win32', env: { ...env, Anthropic_Api_Key: 'k', claude_code_oauth_token: 't' } })
  expect(Object.keys(e).filter((k) => /anthropic_api_key|claude_code_oauth_token/i.test(k))).toEqual([])
})
it('leaves the default server as it is today', () => {
  const e = launchEnv({ id: 'a0', label: 'This PC', kind: 'local', port: 4441 }, o)
  expect(e).toMatchObject({ ANTHROPIC_API_KEY: 'k', ZUMIBOT_AGENTS_DIR: 'a', ZUMIBOT_PORT: '4441', ZUMIBOT_MIGRATE_FROM: o.legacyDir, [LOCAL_UPDATES_ENV]: join(userData, 'server-updates') })
  expect(e['CLAUDE_CONFIG_DIR']).toBeUndefined()
  expect(e['ZUMIBOT_DATA_DIR']).toBeUndefined()
})
it('sets no updates folder in a development run, and no migration folder in WSL', () => {
  expect(launchEnv({ id: 'a0', label: 'x', kind: 'local', port: 4441 }, { ...o, packaged: false })[LOCAL_UPDATES_ENV]).toBeUndefined()
  expect(launchEnv({ id: 'a0', label: 'x', kind: 'local', port: 4441 }, { ...o, inWsl: true })['ZUMIBOT_MIGRATE_FROM']).toBeUndefined()
})
```

- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run zumi-bot-desktop/tests/localProfile.test.ts`

- [ ] **Step 3: Implement `localProfile.ts`**

The default server's environment is what `launchLocal` builds today (`index.ts:484-492`); move that here unchanged. Paths: `dataDir = join(dirname(resolveDataDir(env)), 'zumibot-profiles', key)`; `vaultKeyFile = join(dirname(resolveVaultKeyFile(env, home, resolveDataDir(env))) + '-' + key, 'vault.key')`. `NODE_ENV=production` only when packaged, for both kinds.

- [ ] **Step 4: Run tests, typecheck, commit**

```bash
npx vitest run zumi-bot-desktop/tests/localProfile.test.ts && npm run typecheck
git add zumi-bot-desktop
git commit -m "Desktop: a profile's folders and launch environment"
```

---

### Task 5: One server process per entry

**Files:**
- Create: `zumi-bot-desktop/src/main/localHosts.ts`
- Modify: `zumi-bot-desktop/src/main/index.ts` (the `--- local server ---` section, `connectView`, `disposeView`, `pages:setPort`), `src/main/viewError.ts` (its one `kind === 'local'`)
- Test: `zumi-bot-desktop/tests/localHosts.test.ts`, `tests/viewError.test.ts`

**Interfaces:**
- Consumes: `createLocalHost` (`localHost.ts`, unchanged); `launchEnv`, `updatesDirOf`, `profilePaths` (Task 4); `runsHere`, `HereEntry` (Task 3); `localCookieName` (Task 2).
- Produces, from `localHosts.ts`:
  - `createLocalHosts<T extends { stop(): Promise<void> }>(start: (id: string) => Promise<T>)` returning
    `{ ensure(id): Promise<T>; current(id): T | null; launching(id): boolean; forget(id, s: T): void; stop(id): Promise<void>; stopAll(): Promise<void>; running(): { id: string; server: T }[]; active(): string[] }`. `active()` is every id with a server or a launch in flight. `stop` and `stopAll` keep `createLocalHost`'s rule: a launch in flight is cancelled and its server stopped.
  - `missingFolderError(label: string, dir: string): string` → `` `The Claude account folder for ${label} is missing: ${dir}` ``.
- Produces, in `index.ts` (used by Task 6): `hosts`, `hereRecs(): ViewRec[]`, `defaultRec(): ViewRec | null` (the `kind: 'local'` view), `totals(): { busy: number; processes: number }`, `stopHere(id: string): Promise<void>`, `stopAllHere(): Promise<void>`.

- [ ] **Step 1: Write the failing tests for `localHosts`**

```ts
const fake = () => { const made: string[] = [], stopped: string[] = []
  return { made, stopped, hosts: createLocalHosts(async (id) => { made.push(id); return { id, stop: async () => void stopped.push(id) } }) } }

it('keeps one server per id and reuses it', async () => { /* ensure('a') twice, ensure('b') once → made ['a','b'] */ })
it('stops one without touching the other', async () => { /* stop('a') → stopped ['a'], current('b') still set, active() is ['b'] */ })
it('stops all, a launch in flight included', async () => { /* a start that resolves late: stopAll() then resolve → that server is stopped, ensure rejects LaunchAborted */ })
it('forgets a server that died on its own', async () => { /* forget('a', s) → current('a') null, the next ensure starts again */ })
it('names the missing folder', () => expect(missingFolderError('Work', '/x/.claude-work')).toBe('The Claude account folder for Work is missing: /x/.claude-work'))
```

- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run zumi-bot-desktop/tests/localHosts.test.ts`

- [ ] **Step 3: Implement `localHosts.ts`, then rewire `index.ts`**

- `launchLocal(entry: HereEntry)`: environment from `launchEnv`; builds folder from `updatesDirOf` for `pickServer`, `pruneBuilds` and `forgetBuild`; the update log is `join(<that entry's data dir>, UPDATE_LOG_FILE)` (`resolveDataDir` of the launch environment). Before starting a `profile`, when `existsSync(entry.claudeDir)` is false, reject with `missingFolderError(entry.label, entry.claudeDir)` and start nothing (Review Focus 1). In WSL a `profile` is rejected with "Profiles are not available when the local server runs in WSL."
- The stderr prefix names the entry: `` `[server ${entry.label}] ` ``.
- The cookie is `localCookieName(entry.port)` on the entry's origin, set after its server starts and removed when it stops or leaves (`dropCookie(origin, port)`), and `LOCAL_COOKIE` is no longer set.
- Busy, process and awake polling: one timer per running server, kept in a `Map` by entry id; `totals()` sums them. `awake` watches every running server.
- `connectView`, the exit handler (restart on `LOCAL_RESTART_EXIT`, error page otherwise), `showLocalError`, `pages:setPort` and `pages:retry` take the view's own entry and host. `viewError.ts` uses `runsHere`.
- `stopHere(id)` does for one entry what `stopLocal` did: the island's origin goes when it is home's, `mission.closeOrigin`, stop, drop the cookie. `stopAllHere()` does it for each.
- Leave `removeLocal`, the quit guard, the update hold and Sync on the default server only for now (they read `defaultRec()`), so the app still runs after this task.

- [ ] **Step 4: Test the missing folder through `viewError`**

Add to `tests/viewError.test.ts`: `localFailure(missingFolderError('Work', '/x'), 4442, false)` gives an error whose text holds "The Claude account folder for Work is missing" and whose kind is not `port`.

- [ ] **Step 5: Run the desktop tests, typecheck, lint**

Run: `npx vitest run --project zumibot` (the desktop workspace's project name), `npm run typecheck`, `npm run lint`
Expected: pass.

- [ ] **Step 6: Commit**

```bash
git add zumi-bot-desktop
git commit -m "Desktop: a server process, cookie and counts per entry on this computer"
```

---

### Task 6: Stopping, removing, quitting and updating with several servers

**Files:**
- Modify: `zumi-bot-desktop/src/main/index.ts` (`removeLocal`, `stopForUpdate`, `startAfterUpdate`, `consentToUpdate`, `noteDeclined`, `saveLateEdits`, `leaveForUpdate`, the window's `getState`/`stopAll`/`refreshState`, `pages:remove`, the Sync deps)
- Create: `zumi-bot-desktop/src/main/hereGuard.ts`
- Test: `zumi-bot-desktop/tests/hereGuard.test.ts`, existing `tests/quitGuard.test.ts` and `tests/switchServer.test.ts` stay green
- Docs: `docs/architecture/desktop-shell.md`, `docs/architecture/updates.md` (Local mode, the update hold)

**Interfaces:**
- Consumes: `hosts`, `hereRecs`, `defaultRec`, `totals`, `stopHere`, `stopAllHere` (Task 5); `createRemoveLocal` (`switchServer.ts`, unchanged).
- Produces, from `hereGuard.ts` (pure):
  - `sumCounts(per: readonly { busy: number; processes: number }[]): { busy: number; processes: number }`
  - `interface UpdateHold { start: string[] }`; `holdFor(active: readonly string[]): UpdateHold`; `toRestart(hold: UpdateHold | null, running: readonly string[], listed: readonly string[]): string[]`: the held ids still in the list and not running.
  - `buildsToDelete(entry: HereEntry, updatesDir: string | null): string | null`: the profile's own builds folder for a `profile`, `null` for `local` (its folder is the app's) and when not packaged.

- [ ] **Step 1: Write the failing tests**

```ts
expect(sumCounts([{ busy: 2, processes: 0 }, { busy: 1, processes: 3 }])).toEqual({ busy: 3, processes: 3 })
expect(sumCounts([])).toEqual({ busy: 0, processes: 0 })
expect(toRestart(holdFor(['a', 'b']), ['a'], ['a', 'b', 'c'])).toEqual(['b'])
expect(toRestart(holdFor(['a', 'b']), [], ['a'])).toEqual(['a'])          // b left the list meanwhile
expect(toRestart(null, [], ['a'])).toEqual([])
expect(buildsToDelete({ id: 'p', label: 'W', kind: 'profile', port: 4442, claudeDir: '/x' }, '/ud/server-updates-k')).toBe('/ud/server-updates-k')
expect(buildsToDelete({ id: 'l', label: 'This PC', kind: 'local', port: 4441 }, '/ud/server-updates')).toBeNull()
```

- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run zumi-bot-desktop/tests/hereGuard.test.ts`

- [ ] **Step 3: Implement `hereGuard.ts`, then rewire `index.ts`**

- **Remove.** `pages:remove` for any here-entry runs `createRemoveLocal` with that entry's view and server (its own dirty flag, busy and process counts, `stopHere(id)`); one removal at a time, as now. After a `profile` is removed its builds folder (`buildsToDelete`) is deleted, best effort; its data folder and vault key are never touched, and `pages:remove` answers `{ ok: true, kept: <its data folder> }` so the page can say where the chats are (Task 8).
- **Quit.** The window's `getState` gives `totals()` while any here-server runs; `stopAll` is `stopAllHere`; `refreshState` refreshes each running server (the 500 ms timeout per server stays).
- **App update.** `updateHold` is an `UpdateHold` built from `hosts.active()`. `stopForUpdate` asks with the total busy count against `updateConsented` (`mustAskToStop` unchanged), then `stopAllHere()`. `startAfterUpdate` connects `toRestart(...)`. `connectView` under a hold notes the entry's id. A here-page is treated as the Local page was in `consentToUpdate` and `noteDeclined` (`runsHere`); `saveLateEdits` and `leaveForUpdate` treat every here-view as stopped.
- **Sync** stays with `defaultRec()` and its server only (`pause` is `stopHere(default id)`); with no default server Sync's `available` is false.

- [ ] **Step 4: Run the desktop tests, typecheck, lint; update the two docs**

`desktop-shell.md`: quit and remove with several servers on this computer. `updates.md`: each profile has its own builds folder and installs its own server update; the hold and the app update stop all of them.

- [ ] **Step 5: Commit**

```bash
git add zumi-bot-desktop docs/architecture
git commit -m "Desktop: remove, quit, app update and Sync with several servers on this computer"
```

---

### Task 7: Account folders for the manager

**Files:**
- Create: `zumi-bot-desktop/src/main/claudeAccounts.ts`
- Modify: `zumi-bot-desktop/src/main/index.ts` (`pages:servers`, `pages:add`, new `pages:accounts`, `pages:pickFolder`), `src/preload/index.ts`
- Test: `zumi-bot-desktop/tests/claudeAccounts.test.ts`

**Interfaces:**
- Consumes: `claudeFolderId`, `addServer` with `label` (Task 3).
- Produces, from `claudeAccounts.ts`:
  - `interface Account { email: string; org: string | null }`
  - `interface AccountFolder { dir: string; display: string; account: Account; isDefault: boolean; shares: string[] }`; `display` is `~/…` when the folder is inside home; `shares` holds the names among `agents`, `skills`, `projects` whose real path is outside the folder's real path.
  - `readAccount(dir: string, o: { home: string; defaultClaudeDir: string; platform?: NodeJS.Platform }): Account | null`: reads `<home>/.claude.json` for the default folder and `<dir>/.claude.json` otherwise; `oauthAccount.emailAddress` is required, `organizationName` optional; a missing file, a file over 16 MiB, invalid JSON or no `oauthAccount` gives `null`. Never throws.
  - `listAccountFolders(o: { home: string; defaultClaudeDir: string; platform?: NodeJS.Platform }): AccountFolder[]`: `defaultClaudeDir`, then `<home>/.claude` and every `<home>/.claude-*` folder, each once by `claudeFolderId`, only those with an account, sorted by `display`.
  - `sharesLine(shares: readonly string[], target: string): string | null`: `null` for none, else "Shares agents, skills and session logs with ~/.claude (linked folders)." naming only what is shared (`projects` reads as "session logs"), joined with commas and "and".
  - `nextPort(used: readonly number[], first = DEFAULT_LOCAL_PORT): number`: `first` when nothing is used, else the lowest free port above the highest used, at most 65535.
  - `NO_LOGIN = 'No Claude login in this folder. Run claude with CLAUDE_CONFIG_DIR set to it and sign in, then try again.'`
- Produces, IPC (manager's main frame only, as every `pages:*` handler):
  - `pages:accounts` → `{ folders: (AccountFolder & { usedBy: string | null; sharesLine: string | null })[]; port: number; wsl: boolean }`
  - `pages:pickFolder` → opens a folder dialog; `{ ok: true, folder }` with the same shape, `{ ok: false, error: NO_LOGIN }`, or `{ ok: false }` on cancel
  - `pages:add` accepts `{ kind: 'profile', port, claudeDir, label }`, checks `readAccount` again in the main process (the page is not trusted) and answers `NO_LOGIN` when it is `null`
  - `pages:servers` rows gain `account: { display: string; email: string | null } | null` for here-rows, read at each call, never stored

- [ ] **Step 1: Write the failing tests** (a temporary home made with `mkdtempSync`; links made with `symlinkSync(target, path, 'junction')`, which needs no privilege on Windows)

```ts
it('reads the default account from the home file and a profile from its own', …)
it('gives null and never throws for a missing, broken or account-less file', () => {
  // '{"oauthAccount":', '[]', '{"oauthAccount":{}}', no file, a file over the size cap → readAccount(...) === null
})
it('lists the default folder and every signed-in ~/.claude-* once', () => {
  // home holds .claude (+ home/.claude.json), .claude-work (signed in), .claude-empty (no .claude.json), notes/ (ignored)
  // → displays ['~/.claude', '~/.claude-work'], isDefault [true, false]
})
it('says which folders are links out of the account folder', () => {
  // .claude-work/agents and /projects are junctions to .claude/agents and .claude/projects, skills is its own
  // → shares ['agents', 'projects']; sharesLine(...) === 'Shares agents and session logs with ~/.claude (linked folders).'
})
it('reports nothing shared for a folder of its own', () => expect(sharesLine([], '~/.claude')).toBeNull())
it('picks the next free port', () => {
  expect(nextPort([])).toBe(4318)
  expect(nextPort([4441])).toBe(4442)
  expect(nextPort([4441, 4442])).toBe(4443)
})
```

- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run zumi-bot-desktop/tests/claudeAccounts.test.ts`

- [ ] **Step 3: Implement `claudeAccounts.ts` and the IPC**

`usedBy` is the label of the list entry on that folder (`claudeFolderId`); the default folder is used by the `local` entry. `pages:add` for a profile in WSL answers "Profiles are not available when the local server runs in WSL." The folder dialog is `dialog.showOpenDialog` with `openDirectory` and `showHiddenFiles`, parented to the window.

- [ ] **Step 4: Run the desktop tests, typecheck, lint, commit**

```bash
git add zumi-bot-desktop
git commit -m "Desktop: account folders, their links and the manager's calls"
```

---

### Task 8: The manager page

**Files:**
- Modify: `zumi-bot-desktop/src/pages/picker.html`, `picker.js`, `picker.css`
- Test: `zumi-bot-desktop/tests/pickerPage.test.ts`

**Interfaces:**
- Consumes: `window.zumibotPages.accounts()`, `.pickFolder()`, `.addServer({ kind: 'profile', port, claudeDir, label })`, rows with `kind` and `account` (Task 7).

The look is in the mockups: `.superpowers/brainstorm/1510-1797827623/content/profiles-mockups-v2.html`, screens 3 and 4 (open the file in a browser; it is not served by the app).

- [ ] **Step 1: Change the page tests first**

```ts
it('offers an account folder for a server on this computer', () => {
  expect(html).toMatch(/id="profile-name"/)
  expect(html).toMatch(/id="account-list"[^>]*role="radiogroup"/)
  expect(html).toContain('Claude account folder')
  expect(html).toContain('Other folder…')
  for (const m of ['accounts', 'pickFolder']) expect(js).toContain(`pages.${m}(`)
})
it('no longer stops at one server on this computer', () => {
  expect(js).not.toContain('Only one server can run on this computer.')
  expect(js).toContain('Stop and remove?')
})
it('shows each account as text, never as markup', () => expect(js).not.toMatch(/innerHTML|insertAdjacentHTML/))
```

Replace the old "stops a second Local server before submit" test with the second one above.

- [ ] **Step 2: Run and see them fail**

Run: `npx vitest run zumi-bot-desktop/tests/pickerPage.test.ts`

- [ ] **Step 3: Implement**

- Under "On this computer": a **Name** field (`#profile-name`, max 24), the **Claude account folder** radio list (`#account-list`: one row per folder with its `display` in the mono font and `email · org` at the right; a used folder is disabled and reads "used by <label>"; a `sharesLine` shows under its row; last row "Other folder…" with a **Browse** button), then the existing port fold, prefilled from `accounts().port`.
- The card's note reads "Runs inside this app with its own Claude account, chats, agents and secrets." The WSL note stays; in WSL with a server here already the card is disabled with "Only one server can run on this computer in WSL."
- Choosing the default folder sends `{ kind: 'local', port }`; any other sends the `profile` choice. The Name defaults to the folder's base name without a leading `.claude-` or `.`, and to nothing for the default folder.
- A row in the list shows, under the origin, `Claude account: <display> · <email>` for a here-row; the confirm text "Stop and remove?" applies to both here-kinds.
- After a profile is removed (`kept` in the answer), a line under the list reads "Its chats stay in <kept>. Add the same account folder again to get them back." until the next change.
- With no signed-in folder at all the list shows `NO_LOGIN`'s first sentence replaced by "No signed-in Claude account was found on this computer." and only "Other folder…".
- Keyboard: the radio list is reachable by Tab and moved by the arrow keys; Esc behaves as now.

- [ ] **Step 4: Run tests; look at the page**

Run: `npx vitest run zumi-bot-desktop/tests/pickerPage.test.ts zumi-bot-desktop/tests/pageTokens.test.ts`
Expected: pass. Then look at the real page in light and dark: open the manager (Ctrl+Shift+S), add a profile, check its row. `npm run dev` uses the user's real app profile, data folder and port, so ask the user before running it, have them quit the installed app first, and never remove or reorder their existing servers.

- [ ] **Step 5: Commit**

```bash
git add zumi-bot-desktop
git commit -m "Desktop: the manager adds a server on this computer with its own Claude account"
```

---

### Task 9: End to end, and the docs

**Files:**
- Modify: `zumi-bot-desktop/e2e/fleet.e2e.mjs`, the fake `claude` it uses (see `docs/architecture/e2e.md`) so it writes the `CLAUDE_CONFIG_DIR` it was started with to a file the test reads
- Docs: `docs/architecture/fleet.md`, `data.md`, `vault.md`, `e2e.md`; a user page in `zumi-bot-docs` (read `docs/architecture/user-docs.md` for where and how)

- [ ] **Step 1: Add the case to `fleet.e2e.mjs`**

A third entry `{ id: P, label: 'Work', kind: 'profile', port: portP, claudeDir: <tmp>/claude-work }`, the folder holding a `.claude.json` with an `oauthAccount` and an `agents/` folder with one agent. Assert:
1. three views reach their app pages;
2. the `cb_local_<portA>` and `cb_local_<portP>` cookies both exist and A's page still answers an RPC after P started;
3. a chat sent on P ran the fake `claude` with `CLAUDE_CONFIG_DIR` equal to that folder, and one sent on A ran it without that value;
4. P's data folder is `<tmp>/zumibot-profiles/<key>` and holds the chat; A's data folder does not;
5. removing P leaves that folder on disk and A running;
6. adding P's folder again shows its chat.

- [ ] **Step 2: Run it**

Run: `npm run e2e:fleet`
Expected: pass. It needs a display; when the machine has none, say so in the hand-over instead of marking this step done.

- [ ] **Step 3: Write the docs**

- `fleet.md`: the `profile` kind and its rules, the per-entry host, "an older desktop build skips profile entries and loses them if it saves; their data stays on disk", the manager's account list.
- `data.md`: `zumibot-profiles/<key>/` beside the data folder, `<vault key folder>-<key>/`, `<userData>/server-updates-<key>/`, and that removing a profile keeps the first two.
- `vault.md`: one key per profile.
- User page: what a profile is, how to add one, that an account folder must be signed in first (`CLAUDE_CONFIG_DIR=<folder> claude`, then `/login`), what is and is not separate (other engines' logins, git identity and file access are shared), linked folders.

- [ ] **Step 4: Everything once more**

Run: `npm test && npm run typecheck && npm run lint`
Expected: pass.

- [ ] **Step 5: Commit**

```bash
git add zumi-bot-desktop zumi-bot-server docs zumi-bot-docs
git commit -m "Profiles: fleet e2e with two account folders, and the docs"
```
