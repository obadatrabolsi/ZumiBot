// The manager's words and choices, kept out of picker.js so tests/pickerForm.test.ts can run them. A plain page
// script (no module on a file: page), loaded before picker.js. Emails and paths here are text only, never markup.
globalThis.pickerForm = (() => {
  const NAME_MAX = 24 // a server name's limit (servers.ts)
  const NO_ACCOUNT = 'No signed-in Claude account was found on this computer.'
  const SIGNED_OUT = 'not signed in yet: run claude to sign in'
  const CHOOSE_FOLDER = 'Choose a Claude account folder, or Browse for one.'
  const WSL_FULL = 'Only one server can run on this computer in WSL.'
  const SIGN_IN_HINT =
    'Another account? Run claude with CLAUDE_CONFIG_DIR set to a new folder, sign in with /login, then pick that folder here.'
  const usedByError = (label) => `That Claude account folder is already used by ${label}.` // as servers.ts addServer says it

  const runsHere = (kind) => kind === 'local' || kind === 'profile'

  /** The Name a folder suggests: its base name without a leading `.claude-` or `.`; none for the default folder. */
  function folderLabel(folder) {
    if (!folder || folder.isDefault) return ''
    const base =
      String(folder.dir)
        .replace(/[\\/]+$/, '')
        .split(/[\\/]/)
        .pop() ?? ''
    return base
      .replace(/^(\.claude-|\.)/, '')
      .trim()
      .slice(0, NAME_MAX)
  }

  /** The Name follows the chosen folder until the user types their own. */
  function nameAfter(current, lastAuto, folder) {
    const auto = folderLabel(folder)
    return { value: current.trim() === '' || current === lastAuto ? auto : current, auto }
  }

  // The default folder is listed signed out too (the Local server starts without a login): it says so instead.
  function folderMeta(folder) {
    if (folder.usedBy) return `used by ${folder.usedBy}`
    if (!folder.account) return SIGNED_OUT
    return folder.account.org ? `${folder.account.email} · ${folder.account.org}` : folder.account.email
  }

  // A hint, not a stop: the default folder stays listed and can be added signed out.
  const noAccountHint = (folders) => (folders.some((f) => f.account) ? '' : NO_ACCOUNT)

  /** The folder to check: the one kept if still free, else the default, else the first free one, else Other folder. */
  function firstChoice(folders, keep) {
    if (keep === 'other') return 'other'
    const free = folders.filter((f) => !f.usedBy)
    const pick = free.find((f) => f.dir === keep) ?? free.find((f) => f.isDefault) ?? free[0]
    return pick ? pick.dir : 'other'
  }

  /**
   * What Add sends. The default folder is the Local server; with a typed name it goes as a profile, which the shell
   * turns into the Local entry with that name (servers.ts addServer), so the name is not lost.
   */
  function addChoice(folder, port, name) {
    const label = String(name ?? '').trim()
    if (folder.isDefault && !label) return { kind: 'local', port }
    return label ? { kind: 'profile', port, claudeDir: folder.dir, label } : { kind: 'profile', port, claudeDir: folder.dir }
  }

  /** The port to prefill: the default folder (and WSL's one server) gets its old port back while it is free. */
  const portFor = (folder, acc) => ((acc.wsl || folder?.isDefault) && acc.defaultPort ? acc.defaultPort : acc.port)

  // The shell's port errors ("Enter a port…", a taken address): the port field gets the focus, not the folder list.
  const portProblem = (error) => typeof error === 'string' && /\bport\b|already in the list/i.test(error)

  // Signed out: the default server starts anyway and signs in later; a profile needs its folder's login.
  function accountLine(row) {
    if (!runsHere(row.kind) || !row.account) return null
    const note = row.account.email ?? (row.kind === 'local' ? SIGNED_OUT : 'not signed in')
    return `Claude account: ${row.account.display} · ${note}`
  }

  /** The second click's words; a profile's names the data folder that stays on disk. */
  const removeConfirm = (row) => ({
    text: runsHere(row.kind) ? 'Stop and remove?' : 'Remove?',
    note: row.kind === 'profile' && row.dataDir ? `Its chats stay in ${row.dataDir}.` : ''
  })

  const keptLine = (kept) => `Its chats stay in ${kept}. Add the same account folder again to get them back.`

  return Object.freeze({
    CHOOSE_FOLDER,
    WSL_FULL,
    SIGN_IN_HINT,
    usedByError,
    noAccountHint,
    runsHere,
    folderLabel,
    nameAfter,
    folderMeta,
    firstChoice,
    addChoice,
    portFor,
    portProblem,
    accountLine,
    removeConfirm,
    keptLine
  })
})()
