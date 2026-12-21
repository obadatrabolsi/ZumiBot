import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveVaultKeyFile } from '@zumibot/backend/config'
import { LOCAL_UPDATES_ENV } from '@zumibot/shared/update'
import { launchEnv, profileDataDir, profileKey, profilePaths, STRIPPED, updatesDirOf } from '../src/main/localProfile'

const home = join(tmpdir(), 'h'),
  userData = join(tmpdir(), 'ud'),
  W = join(home, '.claude-work')
const env = { HOME: home, PATH: 'x', ANTHROPIC_API_KEY: 'k', ZUMIBOT_AGENTS_DIR: 'a' }
const o = { env, home, userData, packaged: true, inWsl: false, legacyDir: join(tmpdir(), 'legacy') }

describe('localProfile', () => {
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
    expect(e).toMatchObject({
      CLAUDE_CONFIG_DIR: W,
      ZUMIBOT_DATA_DIR: p.dataDir,
      ZUMIBOT_VAULT_KEY_FILE: p.vaultKeyFile,
      ZUMIBOT_PORT: '4442',
      [LOCAL_UPDATES_ENV]: p.updatesDir,
      NODE_ENV: 'production',
      PATH: 'x'
    })
    for (const k of STRIPPED) expect(e[k]).toBeUndefined()
  })

  it('removes login variables whatever their case on Windows', () => {
    const e = launchEnv(
      { id: 'a1', label: 'W', kind: 'profile', port: 4442, claudeDir: W },
      { ...o, platform: 'win32', env: { ...env, Anthropic_Api_Key: 'k', claude_code_oauth_token: 't' } }
    )
    expect(Object.keys(e).filter((k) => /anthropic_api_key|claude_code_oauth_token/i.test(k))).toEqual([])
  })

  it('leaves no inherited spelling of a name it sets on Windows', () => {
    const e = launchEnv(
      { id: 'a1', label: 'W', kind: 'profile', port: 4442, claudeDir: W },
      {
        ...o,
        platform: 'win32',
        env: { ...env, Claude_Config_Dir: 'old', Zumibot_Data_Dir: 'old', zumibot_local_updates: 'old', node_env: 'dev' }
      }
    )
    expect(
      Object.keys(e)
        .filter((k) => /^(claude_config_dir|zumibot_data_dir|zumibot_local_updates|node_env)$/i.test(k))
        .sort()
    ).toEqual(['CLAUDE_CONFIG_DIR', LOCAL_UPDATES_ENV, 'NODE_ENV', 'ZUMIBOT_DATA_DIR'].sort())
    expect(e['CLAUDE_CONFIG_DIR']).toBe(W)
  })

  it('leaves the default server as it is today', () => {
    const e = launchEnv({ id: 'a0', label: 'This PC', kind: 'local', port: 4441 }, o)
    expect(e).toMatchObject({
      ANTHROPIC_API_KEY: 'k',
      ZUMIBOT_AGENTS_DIR: 'a',
      ZUMIBOT_PORT: '4441',
      ZUMIBOT_MIGRATE_FROM: o.legacyDir,
      [LOCAL_UPDATES_ENV]: join(userData, 'server-updates')
    })
    expect(e['CLAUDE_CONFIG_DIR']).toBeUndefined()
    expect(e['ZUMIBOT_DATA_DIR']).toBeUndefined()
  })

  it('sets no updates folder in a development run, and no migration folder in WSL', () => {
    expect(launchEnv({ id: 'a0', label: 'x', kind: 'local', port: 4441 }, { ...o, packaged: false })[LOCAL_UPDATES_ENV]).toBeUndefined()
    expect(launchEnv({ id: 'a0', label: 'x', kind: 'local', port: 4441 }, { ...o, inWsl: true })['ZUMIBOT_MIGRATE_FROM']).toBeUndefined()
  })

  it('finds a profile builds folder from its folder alone, whatever the inherited vault key says', () => {
    const p = { id: 'a1', label: 'W', kind: 'profile' as const, port: 4442, claudeDir: W }
    const bad = { ...o, env: { ...env, ZUMIBOT_VAULT_KEY_FILE: 'not/absolute' } }
    expect(updatesDirOf(p, bad)).toBe(join(userData, `server-updates-${profileKey(W)}`))
    expect(updatesDirOf(p, o)).toBe(profilePaths({ claudeDir: W, ...o }).updatesDir)
    expect(updatesDirOf(p, { ...bad, packaged: false })).toBeNull()
    expect(updatesDirOf({ id: 'a0', label: 'x', kind: 'local', port: 4441 }, bad)).toBe(join(userData, 'server-updates'))
  })

  it('lets no inherited updates folder reach a profile in a development run', () => {
    const e = launchEnv(
      { id: 'a1', label: 'W', kind: 'profile', port: 4442, claudeDir: W },
      { ...o, packaged: false, platform: 'win32', env: { ...env, zumibot_local_updates: 'old' } }
    )
    expect(Object.keys(e).some((k) => /^zumibot_local_updates$/i.test(k))).toBe(false)
    expect(e['NODE_ENV']).toBeUndefined()
  })

  it('names a profile data folder from its folder alone, whatever the inherited vault key says', () => {
    const bad = { ...env, ZUMIBOT_VAULT_KEY_FILE: 'not/absolute' }
    expect(profileDataDir(W, { env: bad })).toBe(profilePaths({ claudeDir: W, ...o }).dataDir)
    expect(profileDataDir('C:\\Users\\X\\.Claude-Work', { env, platform: 'win32' })).toBe(
      profileDataDir('c:\\users\\x\\.claude-work', { env, platform: 'win32' })
    )
  })
})
