import { mkdirSync, mkdtempSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  accountChoice,
  accountChoices,
  folderRefusal,
  formPorts,
  listAccountFolders,
  managerView,
  nextPort,
  profileRequest,
  NO_LOGIN,
  readAccount,
  sharesLine,
  TOO_LARGE,
  usedPorts
} from '../src/main/claudeAccounts'
import type { ServerEntry, ServerList } from '../src/main/servers'

// Always a made-up home: nothing here reads the real one (os.tmpdir() lies inside it on some machines).
let home: string
const signedIn = (file: string, email = 'a@example.test', org?: string): void =>
  writeFileSync(file, JSON.stringify({ oauthAccount: { emailAddress: email, ...(org ? { organizationName: org } : {}) } }))
const folder = (name: string, email?: string): string => {
  const dir = join(home, name)
  mkdirSync(dir)
  if (email) signedIn(join(dir, '.claude.json'), email)
  return dir
}

beforeEach(() => {
  home = mkdtempSync(join(tmpdir(), 'zb-accounts-'))
})
afterEach(() => rmSync(home, { recursive: true, force: true }))

describe('readAccount', () => {
  it('reads the default account from the home file and a profile from its own', () => {
    const def = folder('.claude')
    signedIn(join(home, '.claude.json'), 'home@example.test', 'Home Org')
    const work = folder('.claude-work', 'work@example.test')
    const o = { home, defaultClaudeDir: def }
    expect(readAccount(def, o)).toEqual({ email: 'home@example.test', org: 'Home Org' })
    expect(readAccount(work, o)).toEqual({ email: 'work@example.test', org: null })
  })

  it('reads the default folder own file when the shell sets CLAUDE_CONFIG_DIR', () => {
    const def = folder('custom', 'custom@example.test')
    signedIn(join(home, '.claude.json'), 'home@example.test')
    expect(readAccount(def, { home, defaultClaudeDir: def, envHasConfigDir: true })?.email).toBe('custom@example.test')
  })

  it('gives null and never throws for a missing, broken or account-less file', () => {
    const dir = folder('.claude-x')
    const file = join(dir, '.claude.json')
    const o = { home, defaultClaudeDir: join(home, '.claude') }
    expect(readAccount(dir, o)).toBeNull() // no file
    for (const body of ['{"oauthAccount":', '[]', '{"oauthAccount":{}}', '{"oauthAccount":{"emailAddress":"  "}}', 'null', '']) {
      writeFileSync(file, body)
      expect(readAccount(dir, o)).toBeNull()
    }
    writeFileSync(file, 'x'.repeat(16 * 1024 * 1024 + 1)) // over the cap: never read
    expect(readAccount(dir, o)).toBeNull()
    expect(readAccount(join(home, 'nope'), o)).toBeNull()
    mkdirSync(join(dir, 'sub'))
    expect(readAccount(join(dir, 'sub'), o)).toBeNull()
  })

  it('reads a file again only once its size or time changes', () => {
    const dir = folder('.claude-c', 'a@example.test')
    const file = join(dir, '.claude.json')
    const o = { home, defaultClaudeDir: join(home, '.claude') }
    // Whole seconds: a time set back by hand must compare equal to the one first read.
    const t = new Date(Date.UTC(2026, 0, 1)),
      later = new Date(Date.UTC(2026, 0, 2))
    utimesSync(file, t, t)
    expect(readAccount(dir, o)?.email).toBe('a@example.test')
    signedIn(file, 'b@example.test') // the same size
    utimesSync(file, t, t)
    expect(statSync(file).mtimeMs).toBe(t.getTime())
    expect(readAccount(dir, o)?.email).toBe('a@example.test') // from the cache: size and time unchanged
    utimesSync(file, later, later)
    expect(readAccount(dir, o)?.email).toBe('b@example.test')
    signedIn(file, 'longer@example.test')
    utimesSync(file, later, later)
    expect(readAccount(dir, o)?.email).toBe('longer@example.test') // a new size alone reads it again
  })
})

describe('listAccountFolders', () => {
  it('lists the default folder and every signed-in ~/.claude-* once', () => {
    const def = folder('.claude')
    signedIn(join(home, '.claude.json'))
    folder('.claude-work', 'w@example.test')
    folder('.claude-empty')
    folder('notes')
    writeFileSync(join(home, '.claude-file'), 'not a folder')
    const list = listAccountFolders({ home, defaultClaudeDir: def })
    expect(list.map((f) => f.display)).toEqual(['~/.claude', '~/.claude-work'])
    expect(list.map((f) => f.isDefault)).toEqual([true, false])
    expect(list[1]?.account?.email).toBe('w@example.test')
  })

  it('always lists the default folder first, signed in or not; another folder only with a login', () => {
    folder('.claude-empty')
    folder('.claude-a', 'a@example.test')
    const def = join(home, '.claude') // not even made yet: the default server can still start and sign in later
    const list = listAccountFolders({ home, defaultClaudeDir: def })
    expect(list.map((f) => [f.display, f.isDefault, f.account])).toEqual([
      ['~/.claude', true, null],
      ['~/.claude-a', false, { email: 'a@example.test', org: null }]
    ])
    expect(list[0]?.shares).toEqual([])
  })

  it('offers the shell CLAUDE_CONFIG_DIR folder and ~/.claude as the other one', () => {
    const custom = folder('custom', 'c@example.test')
    folder('.claude', 'd@example.test')
    const list = listAccountFolders({ home, defaultClaudeDir: custom, envHasConfigDir: true })
    expect(list.map((f) => [f.display, f.isDefault])).toEqual([
      ['~/custom', true],
      ['~/.claude', false]
    ])
  })

  it('writes a folder outside home in full', () => {
    const other = mkdtempSync(join(tmpdir(), 'zb-other-'))
    try {
      signedIn(join(other, '.claude.json'))
      expect(listAccountFolders({ home, defaultClaudeDir: other, envHasConfigDir: true })[0]?.display).toBe(other)
    } finally {
      rmSync(other, { recursive: true, force: true })
    }
  })

  it('says which folders are links out of the account folder', () => {
    const def = folder('.claude')
    signedIn(join(home, '.claude.json'))
    mkdirSync(join(def, 'agents'))
    mkdirSync(join(def, 'projects'))
    const work = folder('.claude-work', 'w@example.test')
    symlinkSync(join(def, 'agents'), join(work, 'agents'), 'junction')
    symlinkSync(join(def, 'projects'), join(work, 'projects'), 'junction')
    mkdirSync(join(work, 'skills'))
    const list = listAccountFolders({ home, defaultClaudeDir: def })
    expect(list.find((f) => !f.isDefault)?.shares).toEqual(['agents', 'projects'])
    expect(list.find((f) => f.isDefault)?.shares).toEqual([])
    const row = accountChoices({ home, defaultClaudeDir: def }, []).find((c) => !c.isDefault)
    expect(row?.sharesLine).toBe('Shares agents and session logs with ~/.claude (linked folders).')
  })
})

describe('sharesLine', () => {
  it('reports nothing shared for a folder of its own', () => expect(sharesLine([], '~/.claude')).toBeNull())
  it('names only what is shared, joined with commas and "and"', () => {
    expect(sharesLine(['skills'], '~/.claude')).toBe('Shares skills with ~/.claude (linked folders).')
    expect(sharesLine(['agents', 'skills', 'projects'], '~/x')).toBe('Shares agents, skills and session logs with ~/x (linked folders).')
  })
})

describe('a folder refused by hand', () => {
  it('says the file is too large instead of no login, and never offers it', () => {
    const big = folder('.claude-big')
    writeFileSync(join(big, '.claude.json'), 'x'.repeat(16 * 1024 * 1024 + 1))
    const plain = folder('.claude-plain')
    const o = { home, defaultClaudeDir: join(home, '.claude') }
    expect(folderRefusal(big, o)).toBe(TOO_LARGE)
    expect(TOO_LARGE).not.toBe(NO_LOGIN)
    expect(TOO_LARGE).toContain('16 MB')
    expect(folderRefusal(plain, o)).toBe(NO_LOGIN)
    expect(accountChoice(big, o, [])).toBeNull()
    expect(listAccountFolders(o).map((f) => f.dir)).not.toContain(big)
    expect(profileRequest({ kind: 'profile', port: 4400, claudeDir: big }, o, [])).toEqual({ error: TOO_LARGE })
  })
})

describe('nextPort', () => {
  it('picks the next free port', () => {
    expect(nextPort([])).toBe(4318)
    expect(nextPort([4441])).toBe(4442)
    expect(nextPort([4441, 4442])).toBe(4443)
    expect(nextPort([4442, 4318])).toBe(4443)
  })
  it('stays within 65535', () => {
    expect(nextPort([65535, 4318])).toBe(4319)
    expect(nextPort([65535])).toBe(4318)
  })
})

describe('the manager calls', () => {
  const local: ServerEntry = { id: 'aaaaaaaa', label: 'This PC', kind: 'local', port: 4318 }
  const list = (work: string): ServerList => ({
    servers: [local, { id: 'bbbbbbbb', label: 'Work', kind: 'profile', port: 4319, claudeDir: work }],
    selected: 'aaaaaaaa'
  })

  it('marks the folders that are used and by whom', () => {
    const def = folder('.claude')
    signedIn(join(home, '.claude.json'))
    const work = folder('.claude-work', 'w@example.test')
    folder('.claude-spare', 's@example.test')
    const o = { home, defaultClaudeDir: def }
    expect(accountChoices(o, list(work).servers).map((c) => [c.display, c.usedBy])).toEqual([
      ['~/.claude', 'This PC'],
      ['~/.claude-spare', null],
      ['~/.claude-work', 'Work']
    ])
    expect(accountChoices(o, []).every((c) => c.usedBy === null)).toBe(true)
  })

  it('checks a folder picked by hand with the same rule', () => {
    const def = folder('.claude')
    const work = folder('.claude-work', 'w@example.test')
    const o = { home, defaultClaudeDir: def }
    expect(accountChoice(work, o, list(work).servers)).toMatchObject({ dir: work, usedBy: 'Work', account: { email: 'w@example.test' } })
    expect(accountChoice(folder('plain'), o, [])).toBeNull()
    expect(accountChoice('relative/dir', o, [])).toBeNull()
    // The default folder is offered signed out too: it is the Local server, which needs no login to start.
    expect(accountChoice(def, o, [])).toMatchObject({ dir: def, isDefault: true, account: null, usedBy: null })
    expect(NO_LOGIN).toMatch(/^No Claude login in this folder\./)
  })

  it('shows the account on each server on this computer, and the data folder a profile keeps', () => {
    const def = folder('.claude')
    signedIn(join(home, '.claude.json'), 'home@example.test')
    const work = folder('.claude-work', 'w@example.test')
    const vps: ServerEntry = { id: 'cccccccc', label: 'Mac', kind: 'vps', url: 'https://mac.example.test' }
    const l = { ...list(work), servers: [...list(work).servers, vps] }
    const view = managerView(l, { home, defaultClaudeDir: def }, (d) => `data:${d}`)
    expect(view.selected).toBe('aaaaaaaa')
    expect(view.servers.map((r) => [r.id, r.account, r.dataDir])).toEqual([
      ['aaaaaaaa', { display: '~/.claude', email: 'home@example.test' }, null],
      ['bbbbbbbb', { display: '~/.claude-work', email: 'w@example.test' }, `data:${work}`],
      ['cccccccc', null, null]
    ])
  })

  it('names a signed-out or missing folder with no email, and still the data folder it keeps', () => {
    const def = folder('.claude')
    const view = managerView(list(join(home, '.claude-gone')), { home, defaultClaudeDir: def }, () => 'd')
    expect(view.servers[0]?.account).toEqual({ display: '~/.claude', email: null }) // the default, signed out
    expect(view.servers[1]?.account).toEqual({ display: '~/.claude-gone', email: null })
    expect(view.servers[1]?.dataDir).toBe('d')
  })

  it('counts the ports of every server on this computer, and a loopback address', () => {
    const l: ServerList = {
      servers: [
        local,
        { id: 'bbbbbbbb', label: 'W', kind: 'profile', port: 4400, claudeDir: join(home, 'x') },
        { id: 'cccccccc', label: 'Dev', kind: 'vps', url: 'http://127.0.0.1:4500' },
        { id: 'dddddddd', label: 'Mac', kind: 'vps', url: 'https://mac.example.test' }
      ],
      selected: null
    }
    expect(usedPorts(l)).toEqual([4318, 4400, 4500])
    expect(nextPort(usedPorts(l))).toBe(4501)
  })

  it("offers the default folder its old port while it is free, so This PC added again keeps its webhook URLs", () => {
    expect(formPorts({ servers: [], selected: null })).toEqual({ port: 4318, defaultPort: 4318 })
    const profile: ServerEntry = { id: 'bbbbbbbb', label: 'W', kind: 'profile', port: 4319, claudeDir: join(home, 'x') }
    expect(formPorts({ servers: [profile], selected: null })).toEqual({ port: 4320, defaultPort: 4318 })
    expect(formPorts({ servers: [local, profile], selected: null })).toEqual({ port: 4320, defaultPort: null })
    const dev: ServerEntry = { id: 'cccccccc', label: 'Dev', kind: 'vps', url: 'http://localhost:4318' }
    expect(formPorts({ servers: [dev], selected: null }).defaultPort).toBeNull()
  })
})

describe('profileRequest', () => {
  it('re-checks what the page sent: the port, the folder and the login', () => {
    const def = folder('.claude')
    signedIn(join(home, '.claude.json'))
    const work = folder('.claude-work', 'w@example.test')
    const o = { home, defaultClaudeDir: def }
    expect(profileRequest({ kind: 'profile', port: 4400, claudeDir: work, label: 'Work' }, o, [])).toEqual({
      choice: { kind: 'profile', port: 4400, claudeDir: work },
      label: 'Work'
    })
    expect(profileRequest({ kind: 'profile', port: 4400, claudeDir: def }, o, [])).toMatchObject({ label: undefined })
    expect(profileRequest({ kind: 'profile', port: 80, claudeDir: work }, o, [])).toEqual({ error: 'Enter a port from 1024 to 65535.' })
    expect(profileRequest({ kind: 'profile', port: 4400, claudeDir: 'rel/dir' }, o, [])).toHaveProperty(
      'error',
      expect.stringContaining('full path')
    )
    expect(profileRequest({ kind: 'profile', port: 4400, claudeDir: join(home, 'missing') }, o, [])).toHaveProperty(
      'error',
      expect.stringContaining('exist')
    )
    expect(profileRequest({ kind: 'profile', port: 4400, claudeDir: folder('plain') }, o, [])).toEqual({ error: NO_LOGIN })
    expect(profileRequest(null, o, [])).toHaveProperty('error')
  })

  it('needs no login for the default folder, only for a profile', () => {
    const def = join(home, '.claude') // signed out and not made yet
    const o = { home, defaultClaudeDir: def }
    expect(profileRequest({ kind: 'profile', port: 4318, claudeDir: def, label: 'Home' }, o, [])).toEqual({
      choice: { kind: 'profile', port: 4318, claudeDir: def },
      label: 'Home'
    })
    expect(profileRequest({ kind: 'profile', port: 4400, claudeDir: folder('.claude-out') }, o, [])).toEqual({ error: NO_LOGIN })
  })
})
