const pages = window.zumibotPages
const pf = window.pickerForm // pickerForm.js: the words and choices
const form = document.getElementById('form')
const url = document.getElementById('url')
const port = document.getElementById('port')
const portRow = document.getElementById('port-row')
const portValue = document.getElementById('port-value')
const urlRow = document.getElementById('url-row')
const localCard = document.getElementById('local-card')
const localInput = localCard.querySelector('input[name="kind"]')
const localNote = document.getElementById('local-note')
const localFields = document.getElementById('local-fields')
const nameRow = document.getElementById('name-row')
const profileName = document.getElementById('profile-name')
const accountRow = document.getElementById('account-row')
const accountEmpty = document.getElementById('account-empty')
const accountList = document.getElementById('account-list')
const otherItem = document.getElementById('other-item')
const otherInput = otherItem.querySelector('input')
const otherPicked = document.getElementById('other-picked')
const browse = document.getElementById('browse')
const pickError = document.getElementById('pick-error')
const keptNote = document.getElementById('kept-note')
const addTitle = document.getElementById('add-title')
const addSection = document.getElementById('add-section')
const showAdd = document.getElementById('show-add')
const cancelAdd = document.getElementById('cancel-add')
// With servers listed, the add form waits behind a button so the list (and Done) fit the window.
let adding = false
const showAddForm = (open) => {
  adding = open
  addSection.hidden = listing.hidden ? false : !open
  showAdd.hidden = listing.hidden || open
  showAdd.setAttribute('aria-expanded', open ? 'true' : 'false')
  cancelAdd.hidden = listing.hidden
}
// Cancel folds the form back and hands focus to the button that opened it.
const closeAddForm = () => {
  url.value = ''
  clearError()
  showAddForm(false)
  showAdd.focus()
}
showAdd.addEventListener('click', () => {
  showAddForm(true)
  form.querySelector('input[name="kind"]:not(:disabled)')?.focus()
})
const error = document.getElementById('error')
const go = document.getElementById('go')
const list = document.getElementById('list')
const listing = document.getElementById('listing')
const done = document.getElementById('done')
const kind = () => form.elements.kind.value

let localNoteText = localNote.textContent

const clearError = () => {
  error.textContent = ''
  pickError.textContent = ''
  url.removeAttribute('aria-invalid')
  port.removeAttribute('aria-invalid')
}
// The account folders as last read (emails for this window only, never logged), and the one Browse found.
let folders = []
let picked = null
let wsl = false
let autoName = '' // the Name the chosen folder suggested; a typed one is kept
let portEdited = false // the port follows the first free one until the user types one
let picking = false

const showKindFields = () => {
  urlRow.hidden = kind() !== 'vps'
  localFields.hidden = kind() !== 'local'
  // Profiles are refused in WSL: there the card is the one Local server, as before.
  nameRow.hidden = accountRow.hidden = wsl
}
const sync = () => {
  showKindFields()
  clearError()
}
form.addEventListener('change', sync)
port.addEventListener('input', () => {
  portEdited = true
  portValue.textContent = port.value
})

const checkedAccount = () => accountList.querySelector('input[name="account"]:checked')
function chosenFolder() {
  const r = checkedAccount()
  if (!r) return null
  if (r === otherInput) return picked
  return folders.find((f) => f.dir === r.value && !f.usedBy) ?? null
}
const applyName = () => {
  const next = pf.nameAfter(profileName.value, autoName, chosenFolder())
  profileName.value = next.value
  autoName = next.auto
}
// The free ports as last read; the port follows the chosen folder until the user types one.
let ports = null
const applyPort = () => {
  if (!ports || portEdited) return
  port.value = String(pf.portFor(chosenFolder(), { ...ports, wsl }))
  portValue.textContent = port.value
}
document.getElementById('account-hint').textContent = pf.SIGN_IN_HINT

// One folder: a native radio, so Tab enters the list once, arrows move the choice and skip a used folder.
function folderRow(f, i) {
  const item = document.createElement('div')
  item.className = 'folder-item'
  const row = document.createElement('div')
  row.className = 'folder'
  const pick = document.createElement('label')
  pick.className = 'folder-pick'
  const input = document.createElement('input')
  input.type = 'radio'
  input.name = 'account'
  input.value = f.dir
  input.disabled = Boolean(f.usedBy)
  const path = document.createElement('span')
  path.className = 'folder-path'
  path.textContent = f.display
  const meta = document.createElement('span')
  meta.className = 'folder-meta'
  meta.textContent = pf.folderMeta(f)
  pick.append(input, path, meta)
  row.appendChild(pick)
  item.appendChild(row)
  if (f.sharesLine) {
    const sub = document.createElement('div')
    sub.className = 'folder-sub'
    sub.id = `folder-sub-${i}`
    sub.textContent = f.sharesLine
    input.setAttribute('aria-describedby', sub.id)
    item.appendChild(sub)
  }
  return item
}

function showPicked() {
  otherPicked.replaceChildren()
  otherPicked.hidden = !picked
  otherInput.removeAttribute('aria-describedby')
  if (!picked) return
  const path = document.createElement('span')
  path.className = 'folder-path'
  path.textContent = picked.display
  const line = document.createElement('div')
  line.append(path, ` · ${pf.folderMeta(picked)}`)
  otherPicked.appendChild(line)
  if (picked.sharesLine) {
    const shares = document.createElement('div')
    shares.textContent = picked.sharesLine
    otherPicked.appendChild(shares)
  }
  otherInput.setAttribute('aria-describedby', 'other-picked')
}

// Redrawn only when the folders change, so a re-read after a rename keeps the focus and the check.
let shownFolders = null
function renderFolders() {
  const key = JSON.stringify(folders)
  if (key === shownFolders) return
  shownFolders = key
  const hadFocus = accountList.contains(document.activeElement)
  const was = checkedAccount()
  const keep = was === otherInput ? 'other' : (was?.value ?? null)
  accountList.replaceChildren(...folders.map(folderRow), otherItem)
  // With no account found anywhere, a hint above the list; the default folder is still listed and can be added.
  accountEmpty.textContent = pf.noAccountHint(folders)
  accountEmpty.hidden = wsl || !accountEmpty.textContent
  const choice = pf.firstChoice(folders, keep)
  for (const r of accountList.querySelectorAll('input[name="account"]'))
    r.checked = r === otherInput ? choice === 'other' : r.value === choice
  showPicked()
  applyName()
  if (hadFocus) (checkedAccount() ?? browse).focus()
}
accountList.addEventListener('change', () => {
  pickError.textContent = ''
  applyName()
  applyPort()
})

// Browse: the shell's folder dialog, then that folder's login by the list's own rule.
browse.addEventListener('click', async () => {
  if (picking) return
  picking = true
  pickError.textContent = ''
  try {
    const res = await pages.pickFolder()
    if (!res?.ok || !res.folder) {
      if (res?.error) pickError.textContent = res.error
      return
    }
    const f = res.folder
    if (f.usedBy) {
      pickError.textContent = pf.usedByError(f.usedBy)
      return
    }
    // A folder the list already shows is checked there, not repeated under Other folder.
    const listed = [...accountList.querySelectorAll('input[name="account"]')].find((r) => r !== otherInput && r.value === f.dir)
    picked = listed ? null : f
    ;(listed ?? otherInput).checked = true
    showPicked()
    applyName()
    applyPort()
    clearError()
  } finally {
    picking = false
  }
})

// On Windows the local server runs inside WSL2, which the user sets up first.
pages.localKind().then((k) => {
  if (k !== 'wsl') return
  localNoteText = 'Run the server in WSL2 on this computer. Needs WSL2 with Node.js 22 and Claude Code installed inside it.'
  if (!localInput.disabled) localNote.textContent = localNoteText
})

// A row's last error, kept across the re-read so the message survives the redraw.
const rowErrors = new Map()
let busy = false

// One call at a time: each change re-reads the list, so two in flight would draw stale rows.
async function change(id, call) {
  if (busy) return
  busy = true
  keptNote.textContent = '' // the line about a removed profile lasts until the next change
  try {
    const res = await call()
    if (res.ok) rowErrors.delete(id)
    else rowErrors.set(id, res.error ?? 'Could not change that server.')
    // A removed profile's chats stay on disk: say where, and how to get them back.
    if (res.ok && res.kept) keptNote.textContent = pf.keptLine(res.kept)
  } finally {
    busy = false
  }
  await refresh()
}

function row(s, i, count) {
  const li = document.createElement('li')
  li.className = 'server'
  li.dataset.id = s.id

  const main = document.createElement('div')
  main.className = 'server-main'
  const name = document.createElement('input')
  name.className = 'name'
  name.type = 'text'
  name.value = s.label
  name.maxLength = 24
  name.setAttribute('aria-label', 'Server name')
  name.spellcheck = false
  name.addEventListener('change', () => change(s.id, () => pages.renameServer(s.id, name.value)))
  name.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') name.blur()
  })
  main.appendChild(name)
  if (s.home) {
    const tag = document.createElement('span')
    tag.className = 'tag'
    tag.textContent = 'Home'
    main.appendChild(tag)
  }
  const buttons = document.createElement('div')
  buttons.className = 'server-buttons'
  // Arrows drawn as SVG: the ↑ ↓ characters fall back to a color emoji font on some systems.
  const arrow = (d) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 16 16')
    svg.setAttribute('aria-hidden', 'true')
    svg.setAttribute('class', 'arrow')
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    p.setAttribute('d', d)
    svg.appendChild(p)
    return svg
  }
  const mk = (text, label, disabled, fn) => {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = 'secondary small'
    b.appendChild(arrow(text === '↑' ? 'M8 13V3M4 7l4-4 4 4' : 'M8 3v10M4 9l4 4 4-4'))
    b.setAttribute('aria-label', `${label} ${s.label}`)
    b.disabled = disabled
    b.addEventListener('click', fn)
    buttons.appendChild(b)
  }
  mk('↑', 'Move up', i === 0, () => change(s.id, () => pages.moveServer(s.id, i - 1)))
  mk('↓', 'Move down', i === count - 1, () => change(s.id, () => pages.moveServer(s.id, i + 1)))
  // Remove asks once in place: a second click within a few seconds removes. Removing a server on this computer also
  // stops it ("Stop and remove?"); a profile's ask also names the data folder its chats stay in.
  const remove = document.createElement('button')
  remove.type = 'button'
  remove.className = 'secondary small'
  remove.textContent = 'Remove'
  remove.setAttribute('aria-label', `Remove ${s.label}`)
  const ask = pf.removeConfirm(s)
  const removeNote = document.createElement('p')
  removeNote.className = 'row-note'
  removeNote.id = `remove-note-${s.id}`
  removeNote.textContent = ask.note
  removeNote.hidden = true
  let armed = null
  const disarm = () => {
    clearTimeout(armed)
    armed = null
    remove.textContent = 'Remove'
    remove.classList.remove('danger')
    remove.setAttribute('aria-label', `Remove ${s.label}`)
    remove.removeAttribute('aria-describedby')
    removeNote.hidden = true
  }
  remove.addEventListener('click', () => {
    if (!armed) {
      remove.textContent = ask.text
      remove.classList.add('danger')
      remove.setAttribute('aria-label', `Confirm: remove ${s.label}`)
      if (ask.note) {
        removeNote.hidden = false
        remove.setAttribute('aria-describedby', removeNote.id)
      }
      armed = setTimeout(disarm, ask.note ? 6000 : 4000) // a path takes longer to read
      return
    }
    disarm()
    void change(s.id, () => pages.removeServer(s.id))
  })
  remove.addEventListener('blur', disarm)
  buttons.appendChild(remove)
  main.appendChild(buttons)
  li.appendChild(main)

  const origin = document.createElement('div')
  origin.className = 'origin'
  origin.textContent = s.origin
  li.appendChild(origin)
  const account = pf.accountLine(s)
  if (account) {
    const line = document.createElement('div')
    line.className = 'origin'
    line.textContent = account
    li.appendChild(line)
  }
  li.appendChild(removeNote)

  const err = document.createElement('p')
  err.className = 'row-error'
  err.setAttribute('role', 'alert')
  err.textContent = rowErrors.get(s.id) ?? ''
  li.appendChild(err)
  return li
}

// The folders and the free port as the shell reads them now; the user's choice stays while it is still free.
function applyAccounts(acc) {
  wsl = acc?.wsl === true
  folders = acc?.folders ?? []
  if (acc) ports = { port: acc.port, defaultPort: acc.defaultPort ?? null }
  renderFolders()
  applyPort() // after the redraw: the check may have moved to another folder
}
// Back from signing in with claude in a terminal: read the folders again, so no "try again" needs a reopen.
window.addEventListener('focus', () => {
  if (!busy) void pages.accounts().then(applyAccounts)
})

async function refresh() {
  const [{ servers }, acc] = await Promise.all([pages.servers(), pages.accounts()])
  for (const id of rowErrors.keys()) if (!servers.some((s) => s.id === id)) rowErrors.delete(id)
  list.replaceChildren(...servers.map((s, i) => row(s, i, servers.length)))
  const any = servers.length > 0
  listing.hidden = !any
  done.hidden = !any // first run has nothing to go back to
  addTitle.hidden = !any
  document.body.classList.toggle('manager-open', any)
  showAddForm(adding)
  // First run's button continues; in the manager the form opens only on request, so its button adds.
  go.textContent = any ? 'Add server' : 'Continue'
  document.getElementById('title').textContent = any ? 'Servers' : 'Where should ZumiBot run?'
  document.getElementById('subtitle').textContent = any
    ? 'The servers this window can show.'
    : "Pick a place for ZumiBot's server. Most people start on this computer."
  applyAccounts(acc)
  // Several servers run here, each on its own account folder; in WSL still only one: say so before the user tries.
  const full = wsl && servers.some((s) => pf.runsHere(s.kind))
  localInput.disabled = full
  localNote.textContent = full ? pf.WSL_FULL : localNoteText
  if (full && localInput.checked) form.elements.kind.value = 'vps'
  showKindFields()
}

// What Add sends, or null after saying what is missing.
function addRequest() {
  if (kind() === 'vps') {
    // A bare host means https (the field asks for an address, not a URL lesson).
    const raw = url.value.trim()
    return { kind: 'vps', url: raw === '' || /^[a-z][a-z0-9+.-]*:\/\//i.test(raw) ? raw : `https://${raw}` }
  }
  if (wsl) return { kind: 'local', port: Number(port.value) }
  const f = chosenFolder()
  if (f) return pf.addChoice(f, Number(port.value), profileName.value)
  error.textContent = pf.CHOOSE_FOLDER
  ;(checkedAccount() === otherInput || !checkedAccount() ? browse : checkedAccount()).focus()
  return null
}

form.addEventListener('submit', async (e) => {
  e.preventDefault()
  if (busy) return
  clearError()
  const request = addRequest()
  if (!request) return
  busy = true
  keptNote.textContent = ''
  go.disabled = cancelAdd.disabled = true
  const label = go.textContent
  go.textContent = kind() === 'vps' ? 'Connecting…' : 'Starting…'
  try {
    const res = await pages.addServer(request)
    if (!res.ok) {
      error.textContent = res.error ?? 'Could not use that server.'
      // A folder the shell refused points back at the list; anything else at its field.
      const onFolder = request.kind === 'profile' && !pf.portProblem(res.error)
      const field = kind() === 'vps' ? url : onFolder ? (checkedAccount() ?? browse) : port
      if (field === url || field === port) field.setAttribute('aria-invalid', 'true')
      if (field === port) portRow.open = true
      field.focus()
    } else {
      url.value = ''
      profileName.value = autoName = ''
      picked = null
      otherInput.checked = false // the next add starts from the first free folder
      shownFolders = null
      portEdited = false
      showAddForm(false)
    }
  } finally {
    busy = false
    go.disabled = cancelAdd.disabled = false
    go.textContent = label
  }
  await refresh()
})

done.addEventListener('click', () => pages.closeManager())
document.getElementById('help').addEventListener('click', () => pages.help('connect'))
cancelAdd.addEventListener('click', closeAddForm)
// Esc folds an open add form first, then leaves the manager like Done; first run has nowhere to go back to.
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || done.hidden) return
  if (adding) closeAddForm()
  else pages.closeManager()
})
refresh()

// The switch shortcut is Cmd+Shift+S on a Mac (switchTrigger.ts).
if (/Mac/.test(navigator.platform)) for (const k of document.querySelectorAll('.switch-key')) k.textContent = 'Cmd+Shift+S'
