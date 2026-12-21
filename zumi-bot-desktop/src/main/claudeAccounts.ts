import { closeSync, fstatSync, openSync, readdirSync, readSync, realpathSync, statSync } from 'node:fs'
import { isAbsolute, posix, win32 } from 'node:path'
import {
  claudeFolderId,
  DEFAULT_LOCAL_PORT,
  managerRows,
  parseServerChoice,
  runsHere,
  type ManagerRow,
  type ServerChoice,
  type ServerEntry,
  type ServerList
} from './servers'

// The account folders the manager offers, read from each folder's `.claude.json` the way the server reads it
// (backend core/claudeAccount.ts). Emails are for the manager window only: nothing here logs one or puts one in an error.

export const NO_LOGIN = 'No Claude login in this folder. Run claude with CLAUDE_CONFIG_DIR set to it and sign in, then try again.'
export const TOO_LARGE = "This folder's .claude.json is over 16 MB, too large to read for its login."

const BAD_PORT = 'Enter a port from 1024 to 65535.'
const NOT_A_FOLDER = 'Choose a folder by its full path; it must exist.'
const CONFIG_MAX = 16 * 1024 * 1024
const LINKABLE = ['agents', 'skills', 'projects'] as const

export interface Account {
  email: string
  org: string | null
}

export interface AccountFolder {
  dir: string
  display: string
  account: Account | null // null only for the default folder signed out: the Local server starts without a login
  isDefault: boolean
  shares: string[]
}

/**
 * `home` is only read through this option, never from the OS, so a test can use a made-up one. `envHasConfigDir` is
 * whether the shell's own CLAUDE_CONFIG_DIR is what `defaultClaudeDir` came from: then the default folder keeps its
 * config inside it, as the server does; otherwise Claude Code keeps the default's in `<home>/.claude.json`.
 */
export interface FolderRules {
  home: string
  defaultClaudeDir: string
  envHasConfigDir?: boolean
  platform?: NodeJS.Platform
}

// A relative path that leaves its base starts with '..' as a whole segment (a folder named '..x' stays inside).
const leaves = (rel: string, p: typeof win32): boolean => rel === '..' || rel.startsWith('..' + p.sep) || p.isAbsolute(rel)

const pathOf = (platform: NodeJS.Platform = process.platform): typeof win32 => (platform === 'win32' ? win32 : posix)
const isDefaultDir = (dir: string, o: FolderRules): boolean =>
  claudeFolderId(dir, o.platform) === claudeFolderId(o.defaultClaudeDir, o.platform)

function configFileOf(dir: string, o: FolderRules): string {
  const p = pathOf(o.platform)
  return isDefaultDir(dir, o) && !o.envHasConfigDir ? p.join(o.home, '.claude.json') : p.join(dir, '.claude.json')
}

type ConfigRead = { account: Account | null; tooLarge: boolean }

// The manager reads every folder's file on each refresh and window focus, and a file can be 16 MB: one read per
// version of it, known by its size, time and file id (a stat is cheap). Bounded: a few folders at most.
const readCache = new Map<string, { size: number; mtimeMs: number; ino: number; read: ConfigRead }>()
const READ_CACHE_MAX = 64

function accountIn(text: string): Account | null {
  const config: unknown = JSON.parse(text)
  const acct = (config as { oauthAccount?: unknown } | null)?.oauthAccount
  if (!acct || typeof acct !== 'object' || Array.isArray(acct)) return null
  const { emailAddress, organizationName } = acct as { emailAddress?: unknown; organizationName?: unknown }
  const email = typeof emailAddress === 'string' ? emailAddress.trim() : ''
  if (!email) return null
  const org = typeof organizationName === 'string' && organizationName.trim() ? organizationName.trim() : null
  return { email, org }
}

/** Never throws: a missing file, broken JSON or no email in `oauthAccount` give no account; an oversized one is never read. */
function readConfig(file: string): ConfigRead {
  let fd: number | null = null
  try {
    fd = openSync(file, 'r')
    const st = fstatSync(fd)
    if (!st.isFile()) return { account: null, tooLarge: false }
    if (st.size > CONFIG_MAX) return { account: null, tooLarge: true } // checked before reading: a huge file is never loaded
    const hit = readCache.get(file)
    if (hit && hit.size === st.size && hit.mtimeMs === st.mtimeMs && hit.ino === st.ino) return hit.read
    const buf = Buffer.alloc(st.size)
    let got = 0
    while (got < buf.length) {
      const n = readSync(fd, buf, got, buf.length - got, got)
      if (n <= 0) break
      got += n
    }
    let account: Account | null = null
    try {
      account = accountIn(buf.subarray(0, got).toString('utf8'))
    } catch {
      // broken JSON: no account, and remembered as such until the file changes
    }
    const read = { account, tooLarge: false }
    if (readCache.size >= READ_CACHE_MAX) readCache.clear()
    readCache.set(file, { size: st.size, mtimeMs: st.mtimeMs, ino: st.ino, read })
    return read
  } catch {
    return { account: null, tooLarge: false }
  } finally {
    if (fd !== null) {
      try {
        closeSync(fd)
      } catch {
        // nothing to do: the read is over
      }
    }
  }
}

/** Never throws: a missing or oversized file, broken JSON or no email in `oauthAccount` all give null. */
export function readAccount(dir: string, o: FolderRules): Account | null {
  return readConfig(configFileOf(dir, o)).account
}

/** Why a folder picked by hand is refused: its file is too large to read, or it holds no login. */
export const folderRefusal = (dir: string, o: FolderRules): string =>
  readConfig(configFileOf(dir, o)).tooLarge ? TOO_LARGE : NO_LOGIN

/** `~/…` inside home, the whole path elsewhere. */
export function displayPath(dir: string, o: Pick<FolderRules, 'home' | 'platform'>): string {
  const p = pathOf(o.platform)
  const rel = p.relative(p.resolve(o.home), p.resolve(dir))
  if (!rel || leaves(rel, p)) return dir
  return `~/${rel.split(p.sep).join('/')}`
}

const realOrNull = (path: string): string | null => {
  try {
    return realpathSync(path)
  } catch {
    return null
  }
}

/** Where a link of an account folder leads: the real folder that holds the first linked one, written as `displayPath`. */
function linkTarget(dir: string, shares: readonly string[], o: FolderRules): string | null {
  const first = shares[0]
  const real = first ? realOrNull(pathOf(o.platform).join(dir, first)) : null
  return real ? displayPath(pathOf(o.platform).dirname(real), o) : null
}

/** The names among agents, skills and projects whose real path lies outside the folder's own real path. */
function sharedNames(dir: string, o: FolderRules): string[] {
  const p = pathOf(o.platform)
  const root = realOrNull(dir)
  if (!root) return []
  const fold = (s: string): string => ((o.platform ?? process.platform) === 'win32' ? s.toLowerCase() : s)
  const out: string[] = []
  for (const name of LINKABLE) {
    const real = realOrNull(p.join(dir, name))
    if (!real) continue
    const rel = p.relative(fold(root), fold(real))
    if (leaves(rel, p)) out.push(name)
  }
  return out
}

// A profile needs its folder's login; the default folder is the Local server, which starts signed out as it always has.
function folderOf(dir: string, o: FolderRules): AccountFolder | null {
  const account = readAccount(dir, o)
  const isDefault = isDefaultDir(dir, o)
  if (!account && !isDefault) return null
  return { dir, display: displayPath(dir, o), account, isDefault, shares: sharedNames(dir, o) }
}

const isDir = (path: string): boolean => {
  try {
    return statSync(path).isDirectory()
  } catch {
    return false
  }
}

/** The default folder first, signed in or not; then `<home>/.claude` and every `<home>/.claude-*` with a login, once each, by display. */
export function listAccountFolders(o: FolderRules): AccountFolder[] {
  const p = pathOf(o.platform)
  const candidates = [o.defaultClaudeDir, p.join(o.home, '.claude')]
  try {
    for (const name of readdirSync(o.home))
      if (name.startsWith('.claude-') && isDir(p.join(o.home, name))) candidates.push(p.join(o.home, name))
  } catch {
    // an unreadable home lists only the first two
  }
  const seen = new Set<string>()
  const out: AccountFolder[] = []
  for (const dir of candidates) {
    const id = claudeFolderId(dir, o.platform)
    if (seen.has(id)) continue
    seen.add(id)
    const f = folderOf(dir, o)
    if (f) out.push(f)
  }
  return out.sort((a, b) =>
    a.isDefault !== b.isDefault ? (a.isDefault ? -1 : 1) : a.display < b.display ? -1 : a.display > b.display ? 1 : 0
  )
}

const SHARE_WORDS: Record<string, string> = { agents: 'agents', skills: 'skills', projects: 'session logs' }

/** "Shares agents, skills and session logs with ~/.claude (linked folders)." naming only what is linked; null for none. */
export function sharesLine(shares: readonly string[], target: string): string | null {
  const words = shares.map((s) => SHARE_WORDS[s] ?? s)
  if (words.length === 0) return null
  const what = words.length === 1 ? (words[0] as string) : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1] as string}`
  return `Shares ${what} with ${target} (linked folders).`
}

/** The lowest free port above the highest used one; `first` when none is used. Wraps to the lowest free from `first` past 65535. */
export function nextPort(used: readonly number[], first = DEFAULT_LOCAL_PORT): number {
  if (used.length === 0) return first
  const next = Math.max(...used) + 1
  if (next <= 65535) return next
  const taken = new Set(used)
  for (let port = first; port <= 65535; port++) if (!taken.has(port)) return port
  for (let port = 1024; port < first; port++) if (!taken.has(port)) return port
  return first
}

/**
 * The add form's ports: the next free one, and the default port while no server holds it, for the default folder: This
 * PC added again keeps the address its webhook URLs name.
 */
export function formPorts(list: ServerList): { port: number; defaultPort: number | null } {
  const used = usedPorts(list)
  return { port: nextPort(used), defaultPort: used.includes(DEFAULT_LOCAL_PORT) ? null : DEFAULT_LOCAL_PORT }
}

/** Ports the list already holds: every server on this computer, and a hosted one on a loopback address (a development run). */
export function usedPorts(list: ServerList): number[] {
  const out: number[] = []
  for (const s of list.servers) {
    if (runsHere(s)) {
      out.push(s.port)
      continue
    }
    try {
      const u = new URL(s.url)
      if ((u.hostname === '127.0.0.1' || u.hostname === 'localhost') && u.port) out.push(Number(u.port))
    } catch {
      // a url that does not parse holds no port
    }
  }
  return out
}

export type AccountChoice = AccountFolder & { usedBy: string | null; sharesLine: string | null }

function choiceOf(f: AccountFolder, o: FolderRules, entries: readonly ServerEntry[]): AccountChoice {
  const id = claudeFolderId(f.dir, o.platform)
  // The default folder belongs to the Local entry, which has no folder of its own in the list.
  const holder = entries.find((s) =>
    s.kind === 'local' ? f.isDefault : s.kind === 'profile' && claudeFolderId(s.claudeDir, o.platform) === id
  )
  const target = linkTarget(f.dir, f.shares, o)
  return { ...f, usedBy: holder?.label ?? null, sharesLine: target ? sharesLine(f.shares, target) : null }
}

/** The add form's list: every signed-in folder, with who uses it. */
export function accountChoices(o: FolderRules, entries: readonly ServerEntry[]): AccountChoice[] {
  return listAccountFolders(o).map((f) => choiceOf(f, o, entries))
}

/** One folder (picked by hand, or re-checked on add) by the same rule as the list; null when it is no absolute path, or no login outside the default folder. */
export function accountChoice(dir: string, o: FolderRules, entries: readonly ServerEntry[]): AccountChoice | null {
  if (typeof dir !== 'string' || !isAbsolute(dir)) return null
  const f = folderOf(dir, o)
  return f ? choiceOf(f, o, entries) : null
}

export type ManagerRowView = ManagerRow & {
  account: { display: string; email: string | null } | null // null for a hosted server; read at each call, never stored
  dataDir: string | null // the folder a removed profile's chats stay in
}

/** The manager's rows with each server on this computer's account, and the data folder a profile would leave on disk. */
export function managerView(
  list: ServerList,
  o: FolderRules,
  dataDirOf: (claudeDir: string) => string
): { servers: ManagerRowView[]; selected: string | null } {
  const rows = managerRows(list)
  const servers = rows.servers.map((row, i): ManagerRowView => {
    const s = list.servers[i] as ServerEntry
    if (!runsHere(s)) return { ...row, account: null, dataDir: null }
    const dir = s.kind === 'profile' ? s.claudeDir : o.defaultClaudeDir
    // Signed out or gone, the folder is still named: the page adds the signed-out note.
    return {
      ...row,
      account: { display: displayPath(dir, o), email: readAccount(dir, o)?.email ?? null },
      dataDir: s.kind === 'profile' ? dataDirOf(s.claudeDir) : null
    }
  })
  return { servers, selected: rows.selected }
}

/** A profile asked for by the page, which is not trusted: its port and folder are checked here, its login is read again. */
export function profileRequest(
  raw: unknown,
  o: FolderRules,
  entries: readonly ServerEntry[]
): { choice: ServerChoice; label: string | undefined } | { error: string } {
  const c = parseServerChoice(raw)
  if (c?.kind !== 'profile') {
    const port = (raw as { port?: unknown } | null)?.port
    return { error: typeof port === 'number' && Number.isInteger(port) && port >= 1024 && port <= 65535 ? NOT_A_FOLDER : BAD_PORT }
  }
  // The default folder may have no folder of its own yet (its login sits in the home file): it becomes the Local entry.
  if (!isDefaultDir(c.claudeDir, o) && !isDir(c.claudeDir)) return { error: NOT_A_FOLDER }
  if (!accountChoice(c.claudeDir, o, entries)) return { error: folderRefusal(c.claudeDir, o) }
  const label = (raw as { label?: unknown }).label
  return { choice: c, label: typeof label === 'string' ? label : undefined }
}
