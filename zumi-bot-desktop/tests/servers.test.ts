import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  addServer,
  claudeFolderId,
  defaultFolderClash,
  defaultLabel,
  loadLastTheme,
  loadServerList,
  localRunsInWsl,
  managerRows,
  knownServer,
  moveServer,
  moveTarget,
  parseServerChoice,
  planViews,
  removeServer,
  renameServer,
  saveLastTheme,
  saveServerList,
  selectServer,
  serverOrigin,
  setLocalPort,
  setServerUrl,
  type ServerEntry,
  type ServerList
} from '../src/main/servers'

const D = join(tmpdir(), 'home', '.claude')
const W = join(tmpdir(), 'home', '.claude-work')
const rules = { defaultClaudeDir: D }

describe('parseServerChoice', () => {
  it("accepts {kind:'vps', url:'https://zumibot-server.mhdaljuboori.me'}", () => {
    expect(parseServerChoice({ kind: 'vps', url: 'https://zumibot-server.mhdaljuboori.me' })).toEqual({
      kind: 'vps',
      url: 'https://zumibot-server.mhdaljuboori.me'
    })
  })

  it('accepts local, and drops extra fields', () => {
    expect(parseServerChoice({ kind: 'local', url: 'https://x.test' })).toEqual({ kind: 'local', port: 4318 })
  })

  it('keeps a valid local port and rejects the rest', () => {
    expect(parseServerChoice({ kind: 'local', port: 5000 })).toEqual({ kind: 'local', port: 5000 })
    for (const port of [80, '5000', 70000, 1023, 5000.5, null]) expect(parseServerChoice({ kind: 'local', port })).toBeNull()
  })

  it('normalises a trailing slash to the bare origin', () => {
    expect(parseServerChoice({ kind: 'vps', url: 'https://zumibot-server.mhdaljuboori.me/' })).toEqual({
      kind: 'vps',
      url: 'https://zumibot-server.mhdaljuboori.me'
    })
  })

  it('rejects a url with a path', () => {
    expect(parseServerChoice({ kind: 'vps', url: 'https://zumibot-server.mhdaljuboori.me/app' })).toBeNull()
    expect(parseServerChoice({ kind: 'vps', url: 'https://zumibot-server.mhdaljuboori.me/?a=1' })).toBeNull()
    expect(parseServerChoice({ kind: 'vps', url: 'https://u:p@zumibot-server.mhdaljuboori.me' })).toBeNull()
  })

  it('rejects http://example.com', () => {
    expect(parseServerChoice({ kind: 'vps', url: 'http://example.com' })).toBeNull()
    expect(parseServerChoice({ kind: 'vps', url: 'http://127.0.0.1:8080' })).toBeNull() // packaged: no loopback http
  })

  it('allows loopback http only when asked (unpackaged dev)', () => {
    expect(parseServerChoice({ kind: 'vps', url: 'http://127.0.0.1:8080' }, { allowLoopbackHttp: true })).toEqual({
      kind: 'vps',
      url: 'http://127.0.0.1:8080'
    })
    expect(parseServerChoice({ kind: 'vps', url: 'http://localhost:8080' }, { allowLoopbackHttp: true })).not.toBeNull()
    expect(parseServerChoice({ kind: 'vps', url: 'http://example.com' }, { allowLoopbackHttp: true })).toBeNull()
  })

  it('runs local mode in WSL only on Windows, and only when asked', () => {
    expect(localRunsInWsl('linux')).toBe(false)
    expect(localRunsInWsl('darwin')).toBe(false)
    // Windows runs natively; WSL2 only when asked for.
    expect(localRunsInWsl('win32', {})).toBe(false)
    expect(localRunsInWsl('win32', { ZUMIBOT_LOCAL_WSL: '1' })).toBe(true)
    expect(localRunsInWsl('linux', { ZUMIBOT_LOCAL_WSL: '1' })).toBe(false)
  })

  it('rejects garbage → null', () => {
    for (const raw of [
      null,
      undefined,
      5,
      'x',
      [],
      {},
      { kind: 'vps' },
      { kind: 'vps', url: 3 },
      { kind: 'other' },
      { kind: 'vps', url: 'nope' }
    ]) {
      expect(parseServerChoice(raw)).toBeNull()
    }
  })
})

describe('server.json', () => {
  let dir: string
  let file: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cb-servers-'))
    file = join(dir, 'server.json')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const pc = { servers: [{ id: 'aaaaaaaa', label: 'This PC', kind: 'local' as const, port: 4318 }], selected: 'aaaaaaaa' }

  it('keeps lastTheme across list saves, and ignores a bad one', () => {
    saveServerList(file, pc)
    saveLastTheme(file, 'dark')
    expect(loadLastTheme(file)).toBe('dark')
    saveServerList(file, { ...pc, selected: null })
    expect(loadLastTheme(file)).toBe('dark')
    expect(loadServerList(file, rules).servers).toEqual(pc.servers)
    writeFileSync(file, JSON.stringify({ kind: 'local', lastTheme: 'neon' }))
    expect(loadLastTheme(file)).toBeNull()
  })

  it('saving a theme before any server does not invent one', () => {
    saveLastTheme(file, 'light')
    expect(loadServerList(file, rules)).toEqual({ servers: [], selected: null })
    expect(loadLastTheme(file)).toBe('light')
  })
})

describe('server list v2', () => {
  let dir: string
  let file: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cb-servers-'))
    file = join(dir, 'server.json')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const ID = /^[0-9a-f]{8}$/
  const vps = (n: number): ServerEntry => ({ id: `id${n}`, label: `S${n}`, kind: 'vps', url: `https://s${n}.example.com` })
  const list = (...servers: ServerEntry[]): ServerList => ({ servers, selected: servers[0]?.id ?? null })

  it('reads a v1 local file as a one-server list', () => {
    writeFileSync(file, JSON.stringify({ kind: 'local', port: 5000, lastTheme: 'dark' }))
    const l = loadServerList(file, rules)
    expect(l.servers).toEqual([{ id: expect.stringMatching(ID), label: 'This PC', kind: 'local', port: 5000 }])
    expect(l.selected).toBe(l.servers[0]?.id)
    expect(loadLastTheme(file)).toBe('dark')
  })

  it("reads a v1 vps file with the host's first label", () => {
    writeFileSync(file, JSON.stringify({ kind: 'vps', url: 'https://zumibot-mac.tail73f97a.ts.net' }))
    expect(loadServerList(file, rules).servers[0]).toMatchObject({
      label: 'zumibot-mac',
      kind: 'vps',
      url: 'https://zumibot-mac.tail73f97a.ts.net'
    })
    expect(defaultLabel({ kind: 'vps', url: 'http://127.0.0.1:8080' })).toBe('127.0.0.1')
  })

  it('reads a missing or broken file as empty', () => {
    expect(loadServerList(file, rules)).toEqual({ servers: [], selected: null })
    for (const body of ['{nope', '[]', 'null', '{"v":2,"servers":"x"}', '{"v":2,"servers":[null,5,"x"]}']) {
      writeFileSync(file, body)
      expect(loadServerList(file, rules)).toEqual({ servers: [], selected: null })
    }
  })

  it('round-trips v2 and keeps lastTheme', () => {
    saveLastTheme(file, 'dark')
    const l: ServerList = { servers: [{ id: 'aaaaaaaa', label: 'PC', kind: 'local', port: 4318 }, vps(1)], selected: 'id1' }
    saveServerList(file, l)
    expect(loadServerList(file, rules)).toEqual(l)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({ v: 2, lastTheme: 'dark' })
    expect(loadLastTheme(file)).toBe('dark')
    if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600)
  })

  it('drops invalid v2 entries', () => {
    const many = Array.from({ length: 10 }, (_, i) => vps(i + 10))
    writeFileSync(
      file,
      JSON.stringify({
        v: 2,
        servers: [
          { id: 'a1', label: 'A', kind: 'local', port: 4318 },
          { id: 'bad-url', label: 'B', kind: 'vps', url: 'http://example.com' },
          { id: 'a2', label: 'Second local', kind: 'local', port: 5000 },
          { id: 'dup-origin', label: 'D', kind: 'local', port: 4318 },
          { label: 'no id', kind: 'vps', url: 'https://noid.example.com' },
          { id: 'x/y', label: 'bad id', kind: 'vps', url: 'https://badid.example.com' },
          { id: 'a1', label: 'dup id', kind: 'vps', url: 'https://dupid.example.com' },
          { id: 'e1', label: '', kind: 'vps', url: 'https://empty.example.com' },
          { id: 'e2', label: 'x'.repeat(25), kind: 'vps', url: 'https://long.example.com' },
          ...many
        ],
        selected: 'gone'
      })
    )
    const l = loadServerList(file, rules)
    expect(l.servers).toHaveLength(9) // the tenth valid entry is cut
    expect(l.servers.map((s) => s.id).slice(0, 3)).toEqual(['a1', 'e1', 'e2'])
    expect(l.servers[1]?.label).toBe('empty')
    expect(l.servers[2]?.label).toBe('long')
    expect(l.servers.filter((s) => s.kind === 'local')).toHaveLength(1)
    expect(l.selected).toBe('a1')
  })

  it('setServerUrl moves a hosted server, and its name follows only while it was the default', () => {
    const base = list(
      { id: 'v1', label: 'zumibt', kind: 'vps', url: 'https://zumibt.example.com' },
      { id: 'v2', label: 'Home Mac', kind: 'vps', url: 'https://mac.example.com' }
    )
    const a = setServerUrl(base, 'v1', 'https://zumibot.example.com') as ServerList
    expect(a.servers[0]).toEqual({ id: 'v1', label: 'zumibot', kind: 'vps', url: 'https://zumibot.example.com' })
    const b = setServerUrl(base, 'v2', 'https://mini.example.com') as ServerList
    expect(b.servers[1]).toMatchObject({ label: 'Home Mac', url: 'https://mini.example.com' })
    expect(setServerUrl(base, 'v1', 'https://mac.example.com')).toEqual({ error: 'That server is already in the list.' })
    expect(setServerUrl(list({ id: 'l1', label: 'PC', kind: 'local', port: 4318 }), 'l1', 'https://x.example.com')).toEqual({
      error: 'Only a server you host has an address.'
    })
  })

  it('setLocalPort moves only the Local server, keeping its id, name and place', () => {
    const base = list(vps(1), { id: 'l1', label: 'PC', kind: 'local', port: 4318 })
    const next = setLocalPort(base, 'l1', 4400) as ServerList
    expect(next.servers[1]).toEqual({ id: 'l1', label: 'PC', kind: 'local', port: 4400 })
    expect(next.servers[0]).toBe(base.servers[0])
    expect(setLocalPort(base, base.servers[0]!.id, 4400)).toEqual({ error: 'Only the server on this computer has a port.' })
    expect(base.servers[1]).toMatchObject({ port: 4318 }) // input untouched
  })

  it('addServer enforces the list rules', () => {
    const base = list({ id: 'l1', label: 'PC', kind: 'local', port: 4318 }, vps(1))
    expect(addServer(base, { kind: 'local', port: 5000 }, rules)).toEqual({ error: 'Only one Local server can be added.' })
    expect(addServer(base, { kind: 'vps', url: 'https://s1.example.com' }, rules)).toEqual({ error: 'That server is already in the list.' })
    const full = list(...Array.from({ length: 9 }, (_, i) => vps(i)))
    expect(addServer(full, { kind: 'vps', url: 'https://new.example.com' }, rules)).toEqual({ error: 'At most 9 servers.' })
    const ok = addServer(base, { kind: 'vps', url: 'https://zumibot-mac.tail73f97a.ts.net' }, { ...rules, id: 'newid' }) as ServerList
    expect(ok.servers[2]).toEqual({ id: 'newid', label: 'zumibot-mac', kind: 'vps', url: 'https://zumibot-mac.tail73f97a.ts.net' })
    expect(ok.selected).toBe('l1')
    expect(base.servers).toHaveLength(2) // input untouched
    const first = addServer({ servers: [], selected: null }, { kind: 'local', port: 4318 }, rules) as ServerList
    expect(first.servers[0]?.id).toMatch(ID)
    expect(first.selected).toBe(first.servers[0]?.id)
  })

  it('renameServer trims and bounds', () => {
    const l = list(vps(1), vps(2))
    expect((renameServer(l, 'id2', '  Mac  ') as ServerList).servers[1]?.label).toBe('Mac')
    for (const bad of ['', '   ', 'x'.repeat(25)]) {
      expect(renameServer(l, 'id2', bad)).toEqual({ error: 'Enter a name of 1 to 24 characters.' })
    }
    expect((renameServer(l, 'id2', 'x'.repeat(24)) as ServerList).servers[1]?.label).toHaveLength(24)
  })

  it('moveServer puts a server at an index', () => {
    const l = list(vps(1), vps(2), vps(3))
    expect(moveServer(l, 'id3', 0).servers.map((s) => s.id)).toEqual(['id3', 'id1', 'id2'])
    expect(moveServer(l, 'id1', 99).servers.map((s) => s.id)).toEqual(['id2', 'id3', 'id1'])
    expect(moveServer(l, 'id2', -4).servers.map((s) => s.id)).toEqual(['id2', 'id1', 'id3'])
    expect(moveServer(l, 'nope', 0)).toBe(l)
  })

  it('removeServer moves selected', () => {
    const l = { ...list(vps(1), vps(2), vps(3)), selected: 'id2' }
    expect(removeServer(l, 'id3').selected).toBe('id2')
    expect(removeServer(l, 'id2')).toMatchObject({ selected: 'id1' })
    const one = removeServer(list(vps(1)), 'id1')
    expect(one).toEqual({ servers: [], selected: null })
  })

  it('selectServer ignores an unknown id', () => {
    const l = list(vps(1), vps(2))
    expect(selectServer(l, 'id2').selected).toBe('id2')
    expect(selectServer(l, 'nope')).toBe(l)
  })

  it('serverOrigin', () => {
    expect(serverOrigin({ kind: 'local', port: 5000 })).toBe('http://127.0.0.1:5000')
    expect(serverOrigin({ kind: 'vps', url: 'https://a.example.com' })).toBe('https://a.example.com')
  })

  it('loopback http is kept only when allowed', () => {
    saveServerList(file, { servers: [{ id: 'dev', label: 'Dev', kind: 'vps', url: 'http://127.0.0.1:8080' }], selected: 'dev' })
    expect(loadServerList(file, rules).servers).toEqual([])
    expect(loadServerList(file, { ...rules, allowLoopbackHttp: true }).servers).toHaveLength(1)
  })
})

describe('server manager calls', () => {
  const two: ServerList = {
    servers: [
      { id: 'aaaaaaaa', label: 'This PC', kind: 'local', port: 4318 },
      { id: 'bbbbbbbb', label: 'Mac', kind: 'vps', url: 'https://zumibot-mac.example.net' }
    ],
    selected: 'bbbbbbbb'
  }

  it('lists every server with its origin, home on the first only', () => {
    expect(managerRows(two)).toEqual({
      servers: [
        { id: 'aaaaaaaa', label: 'This PC', origin: 'http://127.0.0.1:4318', kind: 'local', claudeDir: null, home: true },
        { id: 'bbbbbbbb', label: 'Mac', origin: 'https://zumibot-mac.example.net', kind: 'vps', claudeDir: null, home: false }
      ],
      selected: 'bbbbbbbb'
    })
    expect(managerRows({ servers: [], selected: null })).toEqual({ servers: [], selected: null })
  })

  it('knows only a string id that is in the list', () => {
    expect(knownServer(two, 'bbbbbbbb')?.label).toBe('Mac')
    expect(knownServer(two, 'cccccccc')).toBeNull()
    expect(knownServer(two, 1)).toBeNull()
    expect(knownServer(two, null)).toBeNull()
    expect(knownServer(two, { id: 'aaaaaaaa' })).toBeNull()
  })

  it('takes a non-negative integer as the move target, and leaves clamping past the end to moveServer', () => {
    expect(moveTarget(0)).toBe(0)
    expect(moveTarget(8)).toBe(8)
    expect(moveTarget(99)).toBe(99)
    for (const bad of [-1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, '1', null, undefined, {}]) expect(moveTarget(bad)).toBeNull()
    expect(moveServer(two, 'aaaaaaaa', 99).servers.map((s) => s.id)).toEqual(['bbbbbbbb', 'aaaaaaaa'])
  })

  it('plans the views: new servers to make, gone servers to drop', () => {
    expect(planViews(['aaaaaaaa', 'bbbbbbbb'], two.servers)).toEqual({ add: [], drop: [] })
    const moved = moveServer(two, 'bbbbbbbb', 0)
    expect(planViews(['aaaaaaaa', 'bbbbbbbb'], moved.servers)).toEqual({ add: [], drop: [] })
    expect(planViews(['aaaaaaaa'], two.servers)).toEqual({ add: ['bbbbbbbb'], drop: [] })
    expect(planViews(['aaaaaaaa', 'bbbbbbbb'], removeServer(two, 'aaaaaaaa').servers)).toEqual({ add: [], drop: ['aaaaaaaa'] })
    expect(planViews(['bbbbbbbb'], [])).toEqual({ add: [], drop: ['bbbbbbbb'] })
  })
})

describe('profiles', () => {
  let dir: string
  let file: string
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cb-servers-'))
    file = join(dir, 'server.json')
  })
  afterEach(() => rmSync(dir, { recursive: true, force: true }))

  const twoHere = (): ServerList => {
    const one = addServer({ servers: [], selected: null }, { kind: 'local', port: 4441 }, rules) as ServerList
    return addServer(one, { kind: 'profile', port: 4442, claudeDir: W }, { ...rules, label: 'Workiom' }) as ServerList
  }

  it('parses a profile and rejects a bad one', () => {
    expect(parseServerChoice({ kind: 'profile', port: 4442, claudeDir: W })).toEqual({ kind: 'profile', port: 4442, claudeDir: W })
    for (const bad of [{ port: 4442 }, { port: 4442, claudeDir: 'relative/dir' }, { port: 80, claudeDir: W }, { port: 4442, claudeDir: 7 }])
      expect(parseServerChoice({ kind: 'profile', ...bad })).toBeNull()
    expect(parseServerChoice({ kind: 'profile', claudeDir: W })).toBeNull() // no default port: that one is Local's
    expect(parseServerChoice({ kind: 'profile', port: 4442, claudeDir: W + '\0x' })).toBeNull()
    expect(parseServerChoice({ kind: 'profile', port: 4442, claudeDir: join(tmpdir(), 'x'.repeat(1100)) })).toBeNull()
  })

  it('adds a profile beside the default server', () => {
    const one = addServer({ servers: [], selected: null }, { kind: 'local', port: 4441 }, rules) as ServerList
    const two = addServer(one, { kind: 'profile', port: 4442, claudeDir: W }, { ...rules, label: 'Workiom' }) as ServerList
    expect(two.servers.map((s) => [s.kind, s.label])).toEqual([
      ['local', 'This PC'],
      ['profile', 'Workiom']
    ])
  })

  it('refuses a second profile on the same folder, however it is written', () => {
    const l = addServer({ servers: [], selected: null }, { kind: 'profile', port: 4442, claudeDir: W }, rules) as ServerList
    expect(l.servers[0]!.label).toBe('work') // no name given: the folder's, without `.claude-`
    expect(addServer(l, { kind: 'profile', port: 4443, claudeDir: W + sep }, rules)).toEqual({
      error: 'That Claude account folder is already used by work.'
    })
    expect(addServer(l, { kind: 'profile', port: 4443, claudeDir: join(W, '..', '.claude-work') }, rules)).toHaveProperty('error')
  })

  it('treats case as the platform does', () => {
    expect(claudeFolderId('C:\\Users\\X\\.Claude-Work', 'win32')).toBe(claudeFolderId('c:\\users\\x\\.claude-work\\', 'win32'))
    expect(claudeFolderId('/home/x/.Claude-Work', 'linux')).not.toBe(claudeFolderId('/home/x/.claude-work', 'linux'))
    expect(claudeFolderId('/home/x/.claude-work/', 'linux')).toBe(claudeFolderId('/home/x/.claude-work', 'linux'))
    expect(claudeFolderId('C:\\', 'win32')).toBe('c:\\') // a root keeps its separator
    expect(claudeFolderId('/', 'linux')).toBe('/')
  })

  it('turns the default folder into the default server', () => {
    const l = addServer({ servers: [], selected: null }, { kind: 'profile', port: 4441, claudeDir: D }, rules) as ServerList
    expect(l.servers[0]).toMatchObject({ kind: 'local', port: 4441 })
    expect(l.servers[0]).not.toHaveProperty('claudeDir')
    expect(addServer(l, { kind: 'profile', port: 4442, claudeDir: D }, rules)).toEqual({ error: 'Only one Local server can be added.' })
  })

  it('refuses a port another server here uses', () => {
    const l = addServer(
      addServer({ servers: [], selected: null }, { kind: 'local', port: 4441 }, rules) as ServerList,
      { kind: 'profile', port: 4442, claudeDir: W },
      rules
    ) as ServerList
    expect(setLocalPort(l, l.servers[1]!.id, 4441)).toEqual({ error: 'That server is already in the list.' })
    const moved = setLocalPort(l, l.servers[1]!.id, 4450) as ServerList
    expect(moved.servers[1]).toMatchObject({ kind: 'profile', port: 4450, claudeDir: W })
    expect(serverOrigin(moved.servers[1]!)).toBe('http://127.0.0.1:4450')
  })

  it('saves a profile under its own kind, and loads it back', () => {
    const l = twoHere()
    saveServerList(file, l)
    const saved = JSON.parse(readFileSync(file, 'utf8')) as { servers: Array<{ kind: string; claudeDir?: string }> }
    expect(saved.servers[1]!.kind).toBe('profile')
    expect(saved.servers[1]!.claudeDir).toBe(W)
    expect(loadServerList(file, rules)).toEqual(l)
  })

  it('drops a loaded profile that repeats a folder, and keeps one on the default folder', () => {
    const p = (id: string, port: number, claudeDir: string) => ({ id, label: id, kind: 'profile', port, claudeDir })
    writeFileSync(file, JSON.stringify({ v: 2, servers: [p('w1', 4442, W), p('w2', 4443, W + sep), p('d1', 4444, D)], selected: 'w1' }))
    const l = loadServerList(file, rules)
    expect(l.servers).toEqual([
      { id: 'w1', label: 'w1', kind: 'profile', port: 4442, claudeDir: W },
      { id: 'd1', label: 'd1', kind: 'profile', port: 4444, claudeDir: D }
    ])
    // Start-up saves at once: the profile must survive a run whose CLAUDE_CONFIG_DIR is its folder.
    saveServerList(file, l)
    expect(loadServerList(file, { defaultClaudeDir: W }).servers.map((s) => s.id)).toEqual(['w1', 'd1'])
  })

  it('refuses to start a profile on the default folder, with a line that names no path or email', () => {
    const d1: ServerEntry = { id: 'd1', label: 'Work', kind: 'profile', port: 4444, claudeDir: D + sep }
    const w1: ServerEntry = { id: 'w1', label: 'Other', kind: 'profile', port: 4442, claudeDir: W }
    const local: ServerEntry = { id: 'l1', label: 'This PC', kind: 'local', port: 4318 }
    const line = defaultFolderClash(d1, rules)
    expect(line).toMatch(/^The Claude account folder for Work is this computer's default one/)
    expect(line).toContain('CLAUDE_CONFIG_DIR')
    expect(line).not.toContain(D)
    expect(defaultFolderClash(w1, rules)).toBeNull()
    expect(defaultFolderClash(local, rules)).toBeNull()
  })

  it('gives a row its folder', () => {
    const rows = managerRows(twoHere()).servers
    expect(rows[1]).toMatchObject({ kind: 'profile', claudeDir: W, label: 'Workiom', origin: 'http://127.0.0.1:4442' })
    expect(rows[0]!.claudeDir).toBeNull()
  })

  it('names a profile after its folder, and falls back when nothing is left', () => {
    expect(defaultLabel({ kind: 'profile', port: 4442, claudeDir: join(tmpdir(), '.claude-' + 'x'.repeat(40)) })).toBe('x'.repeat(24))
    expect(defaultLabel({ kind: 'profile', port: 4442, claudeDir: join(tmpdir(), '.work') })).toBe('work')
    expect(defaultLabel({ kind: 'profile', port: 4442, claudeDir: join(tmpdir(), '.claude-') })).toBe('Profile')
  })
})
