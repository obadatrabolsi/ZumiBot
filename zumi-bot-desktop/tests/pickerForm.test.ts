import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

// pickerForm.js is a plain page script (the manager loads it before picker.js); run it here as the page would.
interface Folder {
  dir: string
  display: string
  account: { email: string; org: string | null } | null
  isDefault: boolean
  shares: string[]
  usedBy: string | null
  sharesLine: string | null
}
interface Row {
  kind: string
  account: { display: string; email: string | null } | null
  dataDir: string | null
}
interface PickerForm {
  CHOOSE_FOLDER: string
  WSL_FULL: string
  SIGN_IN_HINT: string
  portFor(folder: Folder | null, acc: { port: number; defaultPort: number | null; wsl?: boolean }): number
  usedByError(label: string): string
  noAccountHint(folders: Folder[]): string
  runsHere(kind: string): boolean
  folderLabel(folder: Folder | null): string
  nameAfter(current: string, lastAuto: string, folder: Folder | null): { value: string; auto: string }
  folderMeta(folder: Folder): string
  firstChoice(folders: Folder[], keep: string | null): string
  addChoice(folder: Folder, port: number, name: string): Record<string, unknown>
  portProblem(error: string | undefined): boolean
  accountLine(row: Row): string | null
  removeConfirm(row: Row): { text: string; note: string }
  keptLine(kept: string): string
}

const sandbox: { pickerForm?: PickerForm } = {}
runInNewContext(readFileSync(join(__dirname, '../src/pages/pickerForm.js'), 'utf8'), sandbox)
const f = sandbox.pickerForm as PickerForm

const folder = (dir: string, more: Partial<Folder> = {}): Folder => ({
  dir,
  display: dir,
  account: { email: 'me@example.com', org: null },
  isDefault: false,
  shares: [],
  usedBy: null,
  sharesLine: null,
  ...more
})

describe('manager add form', () => {
  it('names a profile after its folder, never after the account, and the default folder not at all', () => {
    expect(f.folderLabel(folder('/home/u/.claude-workiom', { account: { email: 'boss@workiom.com', org: 'Workiom' } }))).toBe('workiom')
    expect(f.folderLabel(folder('C:\\Users\\u\\.claude-work\\'))).toBe('work')
    expect(f.folderLabel(folder('/home/u/.claude'))).toBe('claude') // ~/.claude when CLAUDE_CONFIG_DIR points elsewhere
    expect(f.folderLabel(folder('/data/accounts/Personal'))).toBe('Personal')
    expect(f.folderLabel(folder('/home/u/.claude', { isDefault: true }))).toBe('')
    expect(f.folderLabel(folder('/home/u/.claude-' + 'x'.repeat(40)))).toHaveLength(24)
    expect(f.folderLabel(null)).toBe('')
  })

  it('follows the folder with the name until the user types one', () => {
    const work = folder('/h/.claude-work')
    const home = folder('/h/.claude-home')
    expect(f.nameAfter('', '', work)).toEqual({ value: 'work', auto: 'work' })
    expect(f.nameAfter('work', 'work', home)).toEqual({ value: 'home', auto: 'home' })
    expect(f.nameAfter('Clients', 'work', home)).toEqual({ value: 'Clients', auto: 'home' })
    expect(f.nameAfter('  ', 'work', home)).toEqual({ value: 'home', auto: 'home' })
    expect(f.nameAfter('work', 'work', folder('/h/.claude', { isDefault: true }))).toEqual({ value: '', auto: '' })
  })

  it('shows the account at the right of a folder, or who uses it', () => {
    expect(f.folderMeta(folder('/h/.claude-w', { account: { email: 'a@w.com', org: 'Workiom' } }))).toBe('a@w.com · Workiom')
    expect(f.folderMeta(folder('/h/.claude-p'))).toBe('me@example.com')
    expect(f.folderMeta(folder('/h/.claude', { usedBy: 'DigiSou' }))).toBe('used by DigiSou')
    expect(f.folderMeta(folder('/h/.claude', { isDefault: true, account: null }))).toBe('not signed in yet: run claude to sign in')
    expect(f.folderMeta(folder('/h/.claude', { isDefault: true, account: null, usedBy: 'This PC' }))).toBe('used by This PC')
  })

  it('picks the default folder first, then the first free one, then Other folder', () => {
    const list = [folder('/h/.claude', { isDefault: true, usedBy: 'This PC' }), folder('/h/.claude-a'), folder('/h/.claude-b')]
    expect(f.firstChoice(list, null)).toBe('/h/.claude-a')
    expect(f.firstChoice(list, '/h/.claude-b')).toBe('/h/.claude-b')
    expect(f.firstChoice(list, '/h/.claude')).toBe('/h/.claude-a') // a used folder is never kept
    expect(f.firstChoice(list, 'other')).toBe('other')
    expect(f.firstChoice([folder('/h/.claude-a'), folder('/h/.claude', { isDefault: true })], null)).toBe('/h/.claude')
    expect(f.firstChoice([folder('/h/.claude', { isDefault: true, usedBy: 'This PC' })], null)).toBe('other')
    expect(f.firstChoice([], null)).toBe('other')
  })

  it('sends the default folder as Local and any other as a profile with its name', () => {
    expect(f.addChoice(folder('/h/.claude', { isDefault: true }), 4318, '')).toEqual({ kind: 'local', port: 4318 })
    expect(f.addChoice(folder('/h/.claude-w'), 4319, ' Workiom ')).toEqual({
      kind: 'profile',
      port: 4319,
      claudeDir: '/h/.claude-w',
      label: 'Workiom'
    })
    expect(f.addChoice(folder('/h/.claude-w'), 4319, '  ')).toEqual({ kind: 'profile', port: 4319, claudeDir: '/h/.claude-w' })
    // A name typed for the default folder is kept: the shell turns a profile on the default folder into the Local entry.
    expect(f.addChoice(folder('/h/.claude', { isDefault: true }), 4318, 'Home')).toEqual({
      kind: 'profile',
      port: 4318,
      claudeDir: '/h/.claude',
      label: 'Home'
    })
  })

  it('tells a port error from a folder error', () => {
    expect(f.portProblem('Enter a port from 1024 to 65535.')).toBe(true)
    expect(f.portProblem('That server is already in the list.')).toBe(true)
    expect(f.portProblem('That Claude account folder is already used by Work.')).toBe(false)
    expect(f.portProblem(undefined)).toBe(false)
  })

  it('hints when no folder has an account, the signed-out default still listed', () => {
    const signedOut = folder('/h/.claude', { isDefault: true, account: null })
    expect(f.noAccountHint([signedOut])).toBe('No signed-in Claude account was found on this computer.')
    expect(f.noAccountHint([])).toBe('No signed-in Claude account was found on this computer.')
    expect(f.noAccountHint([signedOut, folder('/h/.claude-w')])).toBe('')
  })

  it('offers a signed-out default folder as the Local server', () => {
    const signedOut = folder('/h/.claude', { isDefault: true, account: null })
    expect(f.firstChoice([signedOut, folder('/h/.claude-w')], null)).toBe('/h/.claude')
    expect(f.addChoice(signedOut, 4318, '')).toEqual({ kind: 'local', port: 4318 })
  })

  it('prefills the old port for the default folder while it is free, the next free one otherwise', () => {
    const def = folder('/h/.claude', { isDefault: true, account: null })
    const work = folder('/h/.claude-w')
    expect(f.portFor(def, { port: 4320, defaultPort: 4318 })).toBe(4318)
    expect(f.portFor(def, { port: 4320, defaultPort: null })).toBe(4320)
    expect(f.portFor(work, { port: 4320, defaultPort: 4318 })).toBe(4320)
    expect(f.portFor(null, { port: 4320, defaultPort: 4318 })).toBe(4320)
    expect(f.portFor(null, { port: 4320, defaultPort: 4318, wsl: true })).toBe(4318) // in WSL the one server is the default
  })

  it('says how to sign in a new account folder', () => {
    expect(f.SIGN_IN_HINT).toBe(
      'Another account? Run claude with CLAUDE_CONFIG_DIR set to a new folder, sign in with /login, then pick that folder here.'
    )
  })

  it('words what is missing or refused', () => {
    expect(f.CHOOSE_FOLDER).toBe('Choose a Claude account folder, or Browse for one.')
    expect(f.usedByError('Work')).toBe('That Claude account folder is already used by Work.')
    expect(f.WSL_FULL).toBe('Only one server can run on this computer in WSL.')
  })
})

describe('manager rows', () => {
  it("names a here-row's account folder and email, and nothing for a hosted one", () => {
    expect(f.accountLine({ kind: 'profile', account: { display: '~/.claude-w', email: 'a@w.com' }, dataDir: '/d' })).toBe(
      'Claude account: ~/.claude-w · a@w.com'
    )
    expect(f.accountLine({ kind: 'local', account: { display: '~/.claude', email: null }, dataDir: null })).toBe(
      'Claude account: ~/.claude · not signed in yet: run claude to sign in'
    )
    expect(f.accountLine({ kind: 'profile', account: { display: '~/.claude-w', email: null }, dataDir: '/d' })).toBe(
      'Claude account: ~/.claude-w · not signed in'
    )
    expect(f.accountLine({ kind: 'local', account: null, dataDir: null })).toBeNull()
    expect(f.accountLine({ kind: 'vps', account: null, dataDir: null })).toBeNull()
    expect(f.runsHere('profile') && f.runsHere('local') && !f.runsHere('vps')).toBe(true)
  })

  it('asks to stop a server here and names where a profile keeps its chats', () => {
    expect(f.removeConfirm({ kind: 'profile', account: null, dataDir: '/d/zumibot-profiles/w' })).toEqual({
      text: 'Stop and remove?',
      note: 'Its chats stay in /d/zumibot-profiles/w.'
    })
    expect(f.removeConfirm({ kind: 'local', account: null, dataDir: null })).toEqual({ text: 'Stop and remove?', note: '' })
    expect(f.removeConfirm({ kind: 'vps', account: null, dataDir: null })).toEqual({ text: 'Remove?', note: '' })
    expect(f.keptLine('/d/p')).toBe('Its chats stay in /d/p. Add the same account folder again to get them back.')
  })
})
