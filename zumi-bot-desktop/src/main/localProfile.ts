import { createHash } from 'node:crypto'
import { dirname, join, posix, win32 } from 'node:path'
import { resolveDataDir, resolveVaultKeyFile } from '@zumibot/backend/config'
import { LOCAL_UPDATES_ENV } from '@zumibot/shared/update'
import { claudeFolderId, type HereEntry } from './servers'

/** Removed from a profile's environment, so it always runs on its own folder's login and folders. */
export const STRIPPED: readonly string[] = [
  'ANTHROPIC_API_KEY',
  'ANTHROPIC_AUTH_TOKEN',
  'CLAUDE_CODE_OAUTH_TOKEN',
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'ZUMIBOT_AGENTS_DIR',
  'ZUMIBOT_MIGRATE_FROM'
]

const SLUG_MAX = 32

/** `<folder name>-<6 hex of the folder's id>`: stable for the folder, so a removed profile added again finds its chats. */
export function profileKey(claudeDir: string, platform: NodeJS.Platform = process.platform): string {
  const p = platform === 'win32' ? win32 : posix
  const slug = p
    .basename(p.resolve(claudeDir))
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, SLUG_MAX)
    .replace(/^-+|-+$/g, '')
  const hash = createHash('sha256').update(claudeFolderId(claudeDir, platform)).digest('hex').slice(0, 6)
  return `${slug || 'profile'}-${hash}`
}

const profileBuilds = (userData: string, key: string): string => join(userData, `server-updates-${key}`)

interface Where {
  env: NodeJS.ProcessEnv
  home: string
  userData: string
  packaged: boolean
  platform?: NodeJS.Platform
}

export interface ProfilePaths {
  key: string
  dataDir: string
  vaultKeyFile: string
  updatesDir: string | null
}

/** A profile's data folder, beside the default data folder and never inside it. From the folder alone: never throws. */
export function profileDataDir(claudeDir: string, o: Pick<Where, 'env' | 'platform'>): string {
  return join(dirname(resolveDataDir(o.env)), 'zumibot-profiles', profileKey(claudeDir, o.platform))
}

/** Throws when an inherited ZUMIBOT_VAULT_KEY_FILE is not usable (resolveVaultKeyFile names it, never its value): the caller shows that. */
export function profilePaths(o: Where & { claudeDir: string }): ProfilePaths {
  const key = profileKey(o.claudeDir, o.platform)
  const dataDir = profileDataDir(o.claudeDir, o)
  const keyDir = dirname(resolveVaultKeyFile(o.env, o.home, resolveDataDir(o.env))) // "vault" stays in its name, as the guard needs
  return {
    key,
    dataDir,
    vaultKeyFile: join(`${keyDir}-${key}`, 'vault.key'),
    updatesDir: o.packaged ? profileBuilds(o.userData, key) : null
  }
}

/** Where a server on this computer keeps downloaded builds: null in a development run. From the folder alone: never throws. */
export function updatesDirOf(entry: HereEntry, o: Pick<Where, 'userData' | 'packaged' | 'platform'>): string | null {
  if (!o.packaged) return null
  return entry.kind === 'profile' ? profileBuilds(o.userData, profileKey(entry.claudeDir, o.platform)) : join(o.userData, 'server-updates')
}

/** A copy of `env` without these names; Windows treats names without case, so there they match that way. */
function withoutNames(env: NodeJS.ProcessEnv, names: readonly string[], platform: NodeJS.Platform): NodeJS.ProcessEnv {
  const fold = (n: string): string => (platform === 'win32' ? n.toUpperCase() : n)
  const drop = new Set(names.map(fold))
  return Object.fromEntries(Object.entries(env).filter(([k]) => !drop.has(fold(k))))
}

/** The environment a server on this computer starts with. `local` is what it always got; a `profile` gets its own folders and no inherited login. */
export function launchEnv(entry: HereEntry, o: Where & { inWsl: boolean; legacyDir: string }): NodeJS.ProcessEnv {
  const platform = o.platform ?? process.platform
  const updates = updatesDirOf(entry, o)
  if (entry.kind === 'local') {
    // A WSL server gets only what wslLaunch forwards; the ClaudeBot data it would migrate is a Linux-only folder.
    const env: NodeJS.ProcessEnv = o.inWsl ? { ...o.env } : { ...o.env, ZUMIBOT_MIGRATE_FROM: o.legacyDir }
    if (o.packaged) env['NODE_ENV'] = 'production'
    // Never a random port: webhook URLs must stay the same between launches.
    env['ZUMIBOT_PORT'] = String(entry.port)
    // Tells the server it may update itself, and where builds go; without it the server says updates are unavailable.
    if (updates) env[LOCAL_UPDATES_ENV] = updates
    return env
  }
  const p = profilePaths({ ...o, claudeDir: entry.claudeDir }) // before the strip: it reads the inherited folders
  const set = ['CLAUDE_CONFIG_DIR', 'ZUMIBOT_DATA_DIR', 'ZUMIBOT_VAULT_KEY_FILE', 'ZUMIBOT_PORT', LOCAL_UPDATES_ENV]
  const env = withoutNames(o.env, [...STRIPPED, ...set, ...(o.packaged ? ['NODE_ENV'] : [])], platform)
  env['CLAUDE_CONFIG_DIR'] = entry.claudeDir
  env['ZUMIBOT_DATA_DIR'] = p.dataDir
  env['ZUMIBOT_VAULT_KEY_FILE'] = p.vaultKeyFile
  env['ZUMIBOT_PORT'] = String(entry.port)
  if (updates) env[LOCAL_UPDATES_ENV] = updates
  if (o.packaged) env['NODE_ENV'] = 'production'
  return env
}
