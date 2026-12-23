import {
  app,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  powerSaveBlocker,
  powerMonitor,
  screen,
  session,
  shell as electronShell,
  Tray,
  WebContentsView,
  webContents
} from 'electron'
import { rm } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { cleanAgentList, type IslandOpenTarget, type IslandSettings } from '@zumibot/shared/island'
import { CHAT_PREFIX } from '@zumibot/shared/appPaths'
import { safeOpenPath } from '@zumibot/shared/desktop'
import { cleanChatId, cleanHexColor } from '@zumibot/shared/popout'
import { ALREADY_UPDATING, LOCAL_RESTART_EXIT, UPDATE_LOG_FILE } from '@zumibot/shared/update'
import { LOCAL_COOKIE, localCookieName } from '@zumibot/shared/localCookie'
import type { DesktopUpdateStatus } from '@zumibot/shared/desktopUpdate'
import { SPONSOR_URL } from '@zumibot/shared/sponsor'
import { checkFleetAnswer, checkFleetKey, parseFleetOpenTarget, type FleetCounts } from '@zumibot/shared/fleet'
import { resolveDataDir } from '@zumibot/backend/config'
import { isThemePref, type ThemePref } from '@zumibot/shared/types'
import { macMenuTemplate } from './appMenu'
import { cleanupAttachmentDirs, openAttachment } from './attachmentsOpen'
import { autostartFile, HIDDEN_FLAG, syncAutostart, wantsHidden } from './autostart'
import { LEGACY_APP_DIR, migrateLegacyShell } from './legacyName'
import { readPortalPrefersDark } from './desktopTheme'
import { CANCELLED, DECLINED, installKind, installQuestion, onPath, recentlyDeclined, relaunchArgs } from './desktopUpdateLogic'
import { appendLog, realPath, relaunchAfterExit, runInstaller } from './desktopUpdateRun'
import { createDesktopUpdater } from './desktopUpdater'
import { createAwakeKeeper } from './awakeBlocker'
import { createDisplayMedia, isWaylandPortal } from './displayMedia'
import { createIslandHost, type IslandHost } from './island'
import { createMissionHost, parseChatId, type MissionHost } from './mission'
import { agentsFor, loadIslandPrefs, renameAgentIn, saveIslandPrefs, withAgents } from './islandPrefs'
import { createLiveListening, type LiveListening } from './liveListening'
import { LaunchAborted } from './localHost'
import { createLocalHosts, LocalRefusal, missingFolderError, PROFILE_IN_WSL, readableFolder } from './localHosts'
import { launchEnv, profileDataDir, updatesDirOf } from './localProfile'
import {
  accountChoice,
  accountChoices,
  folderRefusal,
  formPorts,
  managerView,
  profileRequest,
  type FolderRules
} from './claudeAccounts'
import {
  buildsToDelete,
  holdAlso,
  holdFor,
  mustAskForUpdate,
  syncAllowed,
  toRestart,
  type UpdateConsent,
  type UpdateHold
} from './hereGuard'
import { createHerePolls } from './herePolls'
import { dialogStart, nativeFolderAllowed } from './nativeFolder'
import { createPopoutHost, setPopoutTitleBar, type PopoutHost, type PopoutWindow } from './popouts'
import { portInUse, startLocalServer, type LocalServer } from './localServer'
import { saveBeforeRestart, saveEachDirty } from './closeFlow'
import { createAnswerBroker, createInputClock, fleetRefusal } from './fleetAnswer'
import { createFleetRelay } from './fleetRelay'
import { isPermissionAllowed, isSameOrigin, isWakeMediaAllowed } from './navigation'
import { checkDesktopNotification, createClickRelay, createDesktopNotifier, notificationTitle } from './notifications'
import { isLoginUrl, quietStep } from './quietStart'
import { removeButton, removeMessage, updateMessage } from './quitGuard'
import { contentBounds, OLDER_AFTER_MS, railIcons, retryPlan, viewStateAt, type ViewState } from './railState'
import { raiseWindow, type RaiseMode } from './raiseWindow'
import { captureSources, createScreenPicker, ownWindows } from './screenPicker'
import { forgetBuild, pickServer, pruneBuilds } from './serverPick'
import {
  addServer,
  defaultFolderClash,
  knownServer,
  loadLastTheme,
  loadServerList,
  localRunsInWsl,
  moveServer,
  moveTarget,
  parseServerChoice,
  planViews,
  removeServer,
  renameServer,
  runsHere,
  saveLastTheme,
  saveServerList,
  selectServer,
  serverOrigin,
  setLocalPort,
  setServerUrl,
  type ListRules,
  type ServerChoice,
  type ServerEntry,
  type ServerList
} from './servers'
import { catchShellKeys, createServerView, type ServerViewHandle } from './serverView'
import { loadFailure, localFailure, pageGone, helpUrl, type ErrorPageInfo, type ViewError } from './viewError'
import { createRemoveLocal } from './switchServer'
import { wantsSwitchServer, type FleetShortcut } from './switchTrigger'
import { createDesktopSync } from './syncDesktop'
import { wantsSync } from './syncTrigger'
import { trayMenuTemplate } from './tray'
import { createVoiceHotkey, type VoiceHotkey } from './voiceHotkey'
import { applyHotkeys, planHotkeys } from './hotkeyPatch'
import { startWakeListener } from './wakeListener'
import { askUnsavedChanges, createWindow, lockToOrigin, showHidden, whenRealScreen, windowBackground, type ShellWindow } from './window'
import { loadZoom, nextZoom, saveZoom, type ZoomKey } from './zoom'
import { createAgentCursors } from './agentCursor'
import { parseDesktopCursor } from '@zumibot/shared/desktop'

const SAVE_REPLY_TIMEOUT_MS = 10_000
const BUSY_POLL_MS = 2_000 // the close flow is synchronous, so it reads the last polled running count
const BUSY_REFRESH_MS = 500
const SAVED_SETTLE_MS = 500 // a page reports its editor clean a moment after it says it saved
const AWAKE_POLL_MS = 60_000 // Night Shift's window is hours long: a minute's lag in the blocker does not matter
const WAKE_PAGE = join(__dirname, 'pages/wake.html')

const NOT_ALLOWED = { ok: false, error: 'Not allowed.' }
const UNKNOWN_SERVER = { ok: false, error: 'Unknown server.' }
const UNSAVED = 'Save your changes first.'
const SYNC_RUNNING = { ok: false, error: 'Wait for the current operation to finish.' }

/** One server's view and what the shell keeps about it; `views` is in list order, so views[0] is home. */
interface ViewRec {
  entry: ServerEntry
  handle: ServerViewHandle
  state: ViewState
  appSince: number | null // when it last reached an app page; the rail's 'older' state reads it
  lastError: ViewError | null // what its error page shows
  retryAt: number | null // when the planned automatic retry starts; the error page counts down to it
  dirty: boolean // its agent editor has unsaved edits
  theme: ThemePref | null // what its page last asked for; the window follows the selected view's
  attempt: number // error-page retries since it last reached the server
  retryTimer: ReturnType<typeof setTimeout> | null
  removing: boolean // leaving the list: nothing may connect it again (a retry would restart a Local server being stopped)
  // On an app page (not sign-in, error, crash or mid-navigation): only then is its page sent fleet data or asked to answer.
  live: boolean
  // Its page's last accepted report (memory only): put back if a navigation that dropped it never commits, since the
  // page skips resending an unchanged report.
  lastReport: unknown
  // A click restores the window, then tells the page; the page may not have subscribed yet, so the relay holds it.
  clickRelay: ReturnType<typeof createClickRelay>
  wakeUsable: boolean // its page said its build handles wake clips; only home's is used
  updateDeclinedAt: number | null // when its user last said No to an app update it asked for
}

let shell: ShellWindow | null = null
let list: ServerList = { servers: [], selected: null }
const views: ViewRec[] = []
let manager: WebContentsView | null = null // the server manager page, over the content area while open
let zoom = 1 // one saved factor for every view
const awake = createAwakeKeeper({
  start: () => powerSaveBlocker.start('prevent-app-suspension'),
  stop: (id) => powerSaveBlocker.stop(id),
  isStarted: (id) => powerSaveBlocker.isStarted(id),
  setInterval: (fn, ms) => {
    const t = setInterval(fn, ms)
    t.unref()
    return t
  },
  clearInterval: (t) => clearInterval(t as ReturnType<typeof setInterval>),
  pollMs: AWAKE_POLL_MS
})
let editorDirty = false
let lastError = ''
let desktopDark: Promise<boolean | null> = Promise.resolve(null)
let connecting = 0
let syncDesktop: ReturnType<typeof createDesktopSync> | null = null
let pendingSync = wantsSync(process.argv)
// The app lives in the tray: closing the main window only hides it, and only a quit (tray, logout, app.quit) ends it.
let quitRequested = false
let exiting = false // the app is really quitting (before-quit let it through): the island window may close
let tray: Tray | null = null
let island: IslandHost | null = null // made once the app is ready
let popouts: PopoutHost | null = null // chats popped out into windows of their own; made once the app is ready
let mission: MissionHost | null = null // the Mission Control pop-out, made once the app is ready
// Agents' name tags on the user's own screen (computer use, My computer); windows are made only when a tag shows.
const agentCursors = createAgentCursors({
  onStop: (viewId, chatId) => {
    const r = views.find((v) => v.entry.id === viewId)
    if (r && onAppPage(r)) sendTo(r, 'desktop:agentCursorStop', chatId)
  }
})
let desktopUpdater: ReturnType<typeof createDesktopUpdater> | null = null // the app's own update, made once the app is ready
let desktopInstalling = false // an update was asked for and has not ended
// Running replies the user already agreed to stop: asked by a page on this computer (its own only), or here for any other.
let updateConsent: UpdateConsent = { kind: 'shell', n: 0 }
let updateAsker: ViewRec | null = null // the view that asked for the update that runs now
// From the moment an update wants the servers on this computer stopped until it is over: nothing may start one or a sync.
let updateHold: UpdateHold | null = null
let displayMedia: ReturnType<typeof createDisplayMedia<Electron.WebContents, Electron.WebFrameMain>> | null = null // made once the app is ready
let voiceHotkey: VoiceHotkey | null = null // the desk shortcut that starts and stops a voice conversation on the island
let showHotkey: VoiceHotkey | null = null // the desk shortcut that brings the window to the front, a second instance of the same registrar
let live: LiveListening | null = null // the wake word's orchestration, made with the island
// A login start (--hidden) stays out of sight while the server and the network come up.
let quiet = wantsHidden(process.argv)
const quietStartedAt = Date.now()

/** Shows the main window: `go` takes the user to its workspace, `bring` moves it onto theirs (see raiseWindow). */
function showMain(mode: RaiseMode = 'go'): void {
  endQuiet(false) // the user asked for it: no quiet retry or login detection may act after this
  if (!shell || shell.win.isDestroyed()) return
  const w = shell.win
  whenRealScreen(w, () => raiseWindow(w, mode, () => showHidden(w)))
}

function endQuiet(reveal: boolean): void {
  if (!quiet) return
  quiet = false
  if (reveal) showMain()
}

/** Asks to quit: the main window's close flow runs as today (unsaved edits, running replies). */
function requestQuit(): void {
  quitRequested = true
  if (shell && !shell.win.isDestroyed()) shell.win.close()
  else app.quit()
}

/** The island follows home's app page, and so does the wake word: both need a server to be there. */
function setIslandOrigin(origin: string | null): void {
  island?.setOrigin(origin)
  live?.setConnected(origin !== null)
}

/**
 * The wake word follows home, as the island does: it is usable while home's page says its build handles wake clips
 * (false on each of its page loads until it says so again). Every page reports; only home's counts, read at each change.
 */
function syncWakeUsable(): void {
  live?.setUsable(homeRec()?.wakeUsable === true)
}

function showPendingSync(): void {
  if (!pendingSync || !shell || !syncDesktop || connecting > 0 || updateHold) return
  pendingSync = false
  syncDesktop.open(true)
}

// Electron's Notification (not the HTML5 one, whose permission stays refused for the remote page). Each is kept under
// its server's id, so a click selects that server's view and goes to its page.
let notifier: ReturnType<typeof createDesktopNotifier> | null = null // made once the app is ready
function createNotifier(): void {
  if (!Notification.isSupported()) return
  notifier = createDesktopNotifier({
    create: (o) => new Notification({ title: o.title, body: o.body, silent: o.silent }),
    onClick: (server, chatId, open) => {
      const r = recById(server)
      if (!r) return // its server was removed
      selectView(r)
      showMain()
      r.clickRelay.click(chatId, open)
    }
  })
}

function createTray(): void {
  try {
    // 24 px: the panel scales it down, and the build icon is much larger. The macOS menu bar is 22 pt tall and draws
    // an image at its own size, so there it is 18.
    const size = process.platform === 'darwin' ? 18 : 24
    const image = nativeImage.createFromPath(join(__dirname, 'tray.png')).resize({ width: size, height: size })
    tray = new Tray(image)
    tray.setToolTip('ZumiBot')
    refreshTray()
  } catch (err) {
    console.error('creating the tray failed:', err)
  }
}

// Rebuilt whenever the Live listening setting changes, from Settings or from the tray itself.
function refreshTray(): void {
  if (!tray) return
  const sponsor = (): void => void electronShell.openExternal(SPONSOR_URL)
  tray.setContextMenu(
    Menu.buildFromTemplate(
      trayMenuTemplate({
        open: () => showMain(),
        sponsor,
        quit: requestQuit,
        live: { checked: loadIslandPrefs(islandFile()).liveListening, toggle: toggleLiveListening }
      })
    )
  )
}

/** The tray's checkbox: flips the saved setting through the same place as Settings does. */
function toggleLiveListening(): void {
  const before = loadIslandPrefs(islandFile())
  try {
    saveIslandPrefs(islandFile(), { ...before, liveListening: !before.liveListening })
    live?.setSetting(!before.liveListening)
  } catch (err) {
    console.error('saving the island settings failed:', err)
  }
  refreshTray() // also puts the box back when the save failed
}

const islandFile = (): string => join(app.getPath('userData'), 'island.json')

function applyAutostart(on: boolean): void {
  try {
    // Windows and macOS keep login items themselves; the XDG autostart file is Linux's.
    if (process.platform !== 'linux') {
      if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: on, args: [HIDDEN_FLAG] })
      return
    }
    syncAutostart({
      on,
      packaged: app.isPackaged,
      file: autostartFile(process.env, app.getPath('home')),
      exec: process.env.APPIMAGE ?? process.execPath
    })
  } catch (err) {
    console.error('start at login entry failed:', err) // never fatal: the app works without it
  }
}

const allowLoopbackHttp = (): boolean => !app.isPackaged
const inWsl = localRunsInWsl()
// The default Claude folder is the Local server's account; a profile must not repeat it.
const rules = (): ListRules => ({ defaultClaudeDir: process.env['CLAUDE_CONFIG_DIR'] || join(app.getPath('home'), '.claude') })
// What claudeAccounts.ts reads account folders with: the real home, and whether the default folder came from the shell's CLAUDE_CONFIG_DIR.
const folderRules = (): FolderRules => ({
  home: app.getPath('home'),
  defaultClaudeDir: rules().defaultClaudeDir,
  envHasConfigDir: Boolean(process.env['CLAUDE_CONFIG_DIR'])
})
const serverFile = (): string => join(app.getPath('userData'), 'server.json')
const serverEntry = (): string =>
  app.isPackaged
    ? join(process.resourcesPath, 'server', 'server.mjs')
    : join(app.getAppPath(), '..', 'zumi-bot-server', 'backend', 'dist', 'server.mjs')
// Where a server on this computer finds its folders (localProfile.ts). Builds go in a packaged app's userData only: a dev
// run always serves the fresh local build. A WSL server writes them there too, through the /mnt path wslLaunch translates.
const hereWhere = () => ({ env: process.env, home: app.getPath('home'), userData: app.getPath('userData'), packaged: app.isPackaged })

const zoomFile = (): string => join(app.getPath('userData'), 'zoom.json')
const preloadFile = (): string => join(__dirname, '../preload/index.js')
// Always the static files built next to this bundle: the same under `dev`, `build` and a packaged app. The manager
// grew from the picker and keeps its file name.
type ShellPage = 'picker' | 'error' | 'rail'
const pageFile = (name: ShellPage): string => join(__dirname, 'pages', `${name}.html`)
const pageHref = (name: ShellPage): string => pathToFileURL(pageFile(name)).href

// --- views ---------------------------------------------------------------------------------------------------------

const recById = (id: string): ViewRec | null => views.find((r) => r.entry.id === id) ?? null
const homeRec = (): ViewRec | null => views[0] ?? null
const selectedRec = (): ViewRec | null => (list.selected === null ? null : recById(list.selected))
/** The server on the default Claude folder: Sync follows only it. */
const defaultRec = (): ViewRec | null => views.find((r) => r.entry.kind === 'local') ?? null
/** Every server on this computer, list order. */
const hereRecs = (): ViewRec[] => views.filter((r) => runsHere(r.entry))
const isHome = (r: ViewRec): boolean => views[0] === r
// With one server there is no rail, and Ctrl/Cmd+digit stays the page's.
const many = (): boolean => views.length > 1
const alive = (r: ViewRec): boolean => !r.handle.contents.isDestroyed()
const onErrorPage = (r: ViewRec): boolean => alive(r) && r.handle.contents.getURL() === pageHref('error')
// Its page is on its own server (an app or sign-in page): only that page listens for open requests.
const onAppPage = (r: ViewRec): boolean => alive(r) && isSameOrigin(r.handle.contents.getURL(), r.handle.origin)
const recByOrigin = (origin: string): ViewRec | null => views.find((r) => !r.removing && r.handle.origin === origin) ?? null

/** The way to post to one server's page. */
function sendTo(r: ViewRec, channel: string, ...args: unknown[]): void {
  if (alive(r)) r.handle.contents.send(channel, ...args)
}

function saveList(): void {
  try {
    saveServerList(serverFile(), list)
  } catch (err) {
    console.error('saving the server list failed:', err)
  }
}

// --- IPC trust: a channel answers only the frame it was exposed to -----------------------------------------------

type IpcEvent = Electron.IpcMainEvent | Electron.IpcMainInvokeEvent
// Compared as paths, not hrefs: an install path's drive letter, case or Unicode form can encode differently in a URL.
function isShellFile(url: string, name: ShellPage): boolean {
  if (!url.startsWith('file:')) return false
  try {
    return fileURLToPath(url) === pageFile(name)
  } catch {
    return false
  }
}
const isMainFrameAt = (e: IpcEvent, contents: Electron.WebContents, name: ShellPage): boolean =>
  e.sender === contents && !!e.senderFrame && e.senderFrame === contents.mainFrame && isShellFile(e.senderFrame.url, name)
const recOf = (e: IpcEvent): ViewRec | null => views.find((r) => r.handle.contents === e.sender) ?? null
/** The sending server view, when the frame is on that view's own origin. */
function fromApp(e: IpcEvent): ViewRec | null {
  const r = recOf(e)
  return r && e.senderFrame && isSameOrigin(e.senderFrame.url, r.handle.origin) ? r : null
}
// The island channels also refuse a subframe of the app page: they change what the shell does outside the window.
function fromAppMain(e: IpcEvent): ViewRec | null {
  const r = fromApp(e)
  return r && e.senderFrame === e.sender.mainFrame ? r : null
}
/** The server view whose main frame shows the shell's error page. */
function fromErrorPage(e: IpcEvent): ViewRec | null {
  const r = recOf(e)
  return r && isMainFrameAt(e, r.handle.contents, 'error') ? r : null
}
const fromManager = (e: IpcEvent): boolean => !!manager && isMainFrameAt(e, manager.webContents, 'picker')
const fromRail = (e: IpcEvent): boolean => !!shell && !shell.win.isDestroyed() && isMainFrameAt(e, shell.win.webContents, 'rail')
// A popout's channels answer only its own main frame, on the origin of a server still in the list.
function fromPopout(e: IpcEvent): PopoutWindow | null {
  const p = popouts?.find(e.sender) ?? null
  if (!p || !recByOrigin(p.origin) || !e.senderFrame || e.senderFrame !== e.sender.mainFrame) return null
  return isSameOrigin(e.senderFrame.url, p.origin) ? p : null
}

/** The show shortcut: the window comes forward even from the tray, on the server already selected, and a window already in front stays. */
function showFromShortcut(): void {
  showMain('bring')
  focusContent()
}

/** Stands in for a shortcut that is not made yet (before the island starts); it never registers. */
const NO_HOTKEY = { set: () => ({ ok: false }) }

/** The island is home's: Open in ZumiBot selects home, brings the window and, on its app page, opens the chat named. */
function openMainAt(t: IslandOpenTarget): void {
  const home = homeRec()
  if (home) selectView(home)
  showMain('bring') // the island is how the user stays where they work
  // Only the app page listens; an error page in the view has no one to tell.
  if (t.chatId && home && onAppPage(home)) sendTo(home, 'desktop:islandOpen', t)
}

const islandSettings = (origin: string): IslandSettings => {
  const p = loadIslandPrefs(islandFile())
  return {
    agents: agentsFor(p, origin),
    startAtLogin: p.startAtLogin,
    voiceHotkey: p.voiceHotkey,
    showHotkey: p.showHotkey,
    liveListening: p.liveListening,
    wakeStatus: live?.status() ?? 'off'
  }
}

// --- local server -------------------------------------------------------------------------------------------------
// One server process per entry on this computer (`local` or `profile`), by entry id; each has its own cookie and counts.

const hosts = createLocalHosts(launchLocal)
const polls = createHerePolls<LocalServer>({
  current: (id) => hosts.current(id),
  pollMs: BUSY_POLL_MS,
  refreshMs: BUSY_REFRESH_MS,
  watchAwake: (q) => (q ? awake.watch(q) : awake.stop())
})

/** The default server, while it runs. */
function defaultServer(): LocalServer | null {
  const d = defaultRec()
  return d ? hosts.current(d.entry.id) : null
}

/** One server's running replies now; null when it did not answer in time. */
async function freshBusyOf(id: string): Promise<number | null> {
  try {
    await polls.refresh(id)
    return polls.countsOf(id).busy
  } catch {
    return null
  }
}

/** Each server's running replies now; one that did not answer in time keeps its last count. */
async function freshBusyEach(): Promise<{ id: string; busy: number }[]> {
  await polls.refreshAll()
  return polls.ids().map((id) => ({ id, busy: polls.countsOf(id).busy }))
}

const freshTotalBusy = async (): Promise<number> => (await freshBusyEach()).reduce((a, c) => a + c.busy, 0)

// Only that server's own name: another server on this computer keeps its cookie (cookies ignore the port).
function dropCookie(origin: string, port: number): void {
  void session.defaultSession.cookies.remove(origin, localCookieName(port)).catch(() => {})
}

/** One server on this computer stops: its pages lose it first, then its counts, the server and its cookie. */
async function stopHere(id: string): Promise<void> {
  const r = recById(id)
  if (r && isHome(r)) setIslandOrigin(null) // its page is about to lose the server
  if (r) mission?.closeOrigin(r.handle.origin)
  const s = hosts.current(id)
  polls.stop(id)
  await hosts.stop(id)
  // A launch this stop cancelled may have set up its polling and cookie before it saw the stop.
  polls.dropStale(id)
  const origin = s?.origin ?? (r && runsHere(r.entry) ? r.handle.origin : null)
  if (origin) dropCookie(origin, Number(new URL(origin).port))
}

/** Every server on this computer, a launch in flight included. */
async function stopAllHere(): Promise<void> {
  const ids = new Set([...hereRecs().map((r) => r.entry.id), ...hosts.active()])
  await Promise.all([...ids].map(stopHere))
}

const stopDefault = (): Promise<void> => {
  const d = defaultRec()
  return d ? stopHere(d.entry.id) : Promise.resolve()
}

function showLocalError(id: string, err: unknown): void {
  const r = recById(id)
  const msg = err instanceof Error ? err.message : String(err)
  if (r && runsHere(r.entry)) showViewError(r, localFailure(msg, r.entry.port, false, err instanceof LocalRefusal))
}

async function launchLocal(id: string): Promise<LocalServer> {
  const entry = list.servers.find((e) => e.id === id)
  if (!entry || !runsHere(entry)) throw new Error('Unknown server.')
  if (entry.kind === 'profile') {
    if (inWsl) throw new LocalRefusal(PROFILE_IN_WSL)
    // Never two servers on one folder: kept in the list, but not started while its folder is the default one.
    const clash = defaultFolderClash(entry, rules())
    if (clash) throw new LocalRefusal(clash)
    // Gone, a file or unreadable: never created here, the CLI would make an empty folder and run signed out.
    if (!readableFolder(entry.claudeDir)) throw new LocalRefusal(missingFolderError(entry.label, entry.claudeDir))
  }
  const where = hereWhere()
  let env: NodeJS.ProcessEnv
  try {
    env = launchEnv(entry, { ...where, inWsl, legacyDir: join(app.getPath('appData'), LEGACY_APP_DIR) })
  } catch (err) {
    // An inherited ZUMIBOT_VAULT_KEY_FILE it cannot use: the error names the variable, never its value.
    throw new LocalRefusal(err instanceof Error ? err.message : String(err))
  }
  const dir = updatesDirOf(entry, where)
  const bundled = serverEntry()
  const pick = pickServer({ bundledEntry: bundled, bundledVersion: app.getVersion(), dir })
  if (dir) pruneBuilds(dir, pick.downloaded ? pick.version : null)
  let s: LocalServer | null = null
  const start = (file: string): Promise<LocalServer> =>
    startLocalServer({
      node: process.execPath,
      entry: file,
      env,
      wsl: inWsl,
      onStderr: (line) => console.error(`[server ${entry.label}] ${line}`), // already redacted
      onExit: (code, signal) => {
        if (!s || hosts.current(id) !== s) return
        const gone = s
        hosts.forget(id, gone)
        polls.stop(id)
        if (code === LOCAL_RESTART_EXIT) {
          // An update put a new build in place and asked for this: start again on it. The view stays on the same origin
          // (the port is fixed), and its updating overlay reloads once the new version answers.
          void hosts.ensure(id).catch((err) => {
            if (err instanceof LaunchAborted) return
            dropCookie(gone.origin, entry.port)
            showLocalError(id, err)
          })
          return
        }
        dropCookie(gone.origin, entry.port)
        showLocalError(id, `The local server stopped unexpectedly (${signal ? `signal ${signal}` : `exit code ${code ?? 'unknown'}`}).`)
      }
    })
  try {
    s = await start(pick.entry)
  } catch (err) {
    if (!pick.downloaded || !dir || err instanceof LaunchAborted) throw err
    // The downloaded build would not start: forget it and run the one this app came with. That server's boot settle
    // reads the pending update as failed, with this log as the reason (in this entry's own data folder).
    // A WSL server's data folder is inside WSL, out of reach: there the failure is only in the error the shell shows.
    const log = inWsl ? null : join(resolveDataDir(env), UPDATE_LOG_FILE)
    forgetBuild(dir, pick.version, log, err instanceof Error ? err.message : String(err))
    s = await start(bundled)
  }
  const started = s
  // The name one cookie for every Local server had: best effort, so a stale one does not linger.
  void session.defaultSession.cookies.remove(started.origin, LOCAL_COOKIE).catch(() => {})
  // Its own origin and its own name only, so no other server ever sees the secret or loses its cookie to it.
  await session.defaultSession.cookies.set({
    url: started.origin,
    name: localCookieName(entry.port),
    value: started.secret,
    httpOnly: true,
    sameSite: 'strict'
  })
  polls.start(id, started)
  return started
}

// --- fleet: the relay and the answer gate --------------------------------------------------------------------------
// Reports, entries and answers stay in this process's memory: never logged, written, or put in a URL or notification.

// Home's page only (the relay picks the target); every other page gets nothing from other servers.
const relay = createFleetRelay({
  send: (targetId, others) => {
    const r = recById(targetId)
    if (r) sendTo(r, 'fleet:waiting', others)
  }
})
const inputClock = createInputClock()
const broker = createAnswerBroker({
  // The owner's own page looks the key up and answers; a page that is not up (sign-in, error, reload) cannot.
  send: (serverId, reqId, key, answer) => {
    const r = recById(serverId)
    if (!r || !r.live || !alive(r)) return false
    r.handle.contents.send('fleet:answerAsk', reqId, key, answer)
    return true
  },
  label: (id) => recById(id)?.entry.label ?? id
})

/** Real mouse or key input reached this view (page script cannot raise it). */
function viewInput(r: ViewRec): void {
  inputClock.touch(r.entry.id, Date.now())
}

/** This view's page reached an app page: its reports count, and it may be asked to answer. */
function viewLive(r: ViewRec): void {
  r.live = true
  relay.setAppPage(r.entry.id, true)
  // Its page may have subscribed before this ran; homeLoaded sends the list again either way.
  if (isHome(r)) relay.homeLoaded()
}

/** This view's page is leaving: a navigation began (a reload too), it crashed, or it shows the error page. */
function viewLeaving(r: ViewRec): void {
  const wasLive = r.live
  r.live = false
  // Its entries vanish from home at once, never shown stale, and an answer on its way comes back with a reason now.
  relay.setAppPage(r.entry.id, false)
  broker.dropServer(r.entry.id)
  if (wasLive) {
    r.appSince = null // a page on its way reads as connecting, not as an older server, until it lands
    pushRailIcons()
  }
}

/**
 * Loading stopped. A navigation that never committed (the origin lock blocked it, a 204, a download) left the same app
 * page in place after viewLeaving dropped it: it comes back as it was. A committed one already ran viewNavigated.
 */
function viewSettled(r: ViewRec): void {
  if (r.live || r.removing || r.state !== 'app' || !alive(r) || r.handle.contents.isLoading()) return
  if (viewStateAt(r.handle.contents.getURL(), r.handle.origin, false) !== 'app') return
  setState(r, 'app')
  viewLive(r) // home: homeLoaded resends its list over the cards it kept meanwhile
  if (r.lastReport !== null) relay.report(r.entry.id, r.lastReport)
  // Home may have changed while the old document stayed up: a page that is no longer home holds no foreign cards.
  if (!isHome(r)) sendTo(r, 'fleet:waiting', [])
  viewChanged(r)
}

/** Servers were added, removed, renamed or reordered; before any new view can reach its app page (unknown ids are ignored). */
function fleetSetServers(): void {
  relay.setServers(list.servers.map((s) => ({ id: s.id, label: s.label })))
  for (const r of views) sendTo(r, 'fleet:serverCount', views.length) // Settings reads "Servers…" from two on
}

/** A server is about to leave the list: an answer on its way to it settles now, while it is still known. */
function fleetDropServer(id: string): void {
  broker.dropServer(id)
  inputClock.forget(id)
}

const sameCounts = (a: FleetCounts | null, b: FleetCounts | null): boolean =>
  a === b || (!!a && !!b && a.waiting === b.waiting && a.unread === b.unread && a.running === b.running && a.newMessages === b.newMessages)

/** A view's state or page changed. */
function viewChanged(r: ViewRec): void {
  pushRailIcons()
  if (isHome(r)) updateIsland()
}

/** Servers were added, removed, renamed or reordered. */
function listChanged(): void {
  layout()
  pushRailIcons()
  updateIsland() // home is the first server, so a reorder or a removal can move the island
  fleetSetServers()
}

// --- window layout, rail and island --------------------------------------------------------------------------------

function layout(): void {
  if (!shell || shell.win.isDestroyed()) return
  const [width = 0, height = 0] = shell.win.getContentSize()
  const bounds = contentBounds({ width, height }, many())
  for (const r of views) {
    r.handle.view.setBounds(bounds)
    // Hidden, never unloaded: switching back is instant and keeps the page as it was.
    r.handle.view.setVisible(r.entry.id === list.selected)
  }
  manager?.setBounds(bounds)
}

/** Keyboard focus belongs to what the user sees, never to the rail hidden under a single view. */
function focusContent(): void {
  const c = manager?.webContents ?? selectedRec()?.handle.contents
  if (c && !c.isDestroyed()) c.focus()
}

function pushRailIcons(): void {
  if (!shell || shell.win.isDestroyed()) return
  const icons = railIcons({
    servers: views.map((r) => ({ id: r.entry.id, label: r.entry.label, origin: r.handle.origin })),
    selected: list.selected,
    views: new Map(views.map((r) => [r.entry.id, { state: r.state, appSince: r.appSince }])),
    counts: (id) => relay.counts(id), // none on an app page: connecting, then older (setState's timer re-pushes then)
    now: Date.now()
  })
  shell.win.webContents.send('rail:icons', icons)
}

// The island follows home's app page only: not a login page (the island would redirect there too) or an error.
function updateIsland(): void {
  const home = homeRec()
  setIslandOrigin(home && home.state === 'app' ? home.handle.origin : null)
  syncWakeUsable() // home may be another server now
}

function setState(r: ViewRec, state: ViewState): void {
  if (state === 'app') {
    r.appSince = Date.now()
    setTimeout(pushRailIcons, OLDER_AFTER_MS + 100).unref() // a page that never reports turns 'older' then
  } else r.appSince = null
  r.state = state
}

function selectView(r: ViewRec): void {
  closeManager()
  if (list.selected !== r.entry.id) {
    list = selectServer(list, r.entry.id)
    saveList()
  }
  layout()
  if (alive(r)) {
    r.handle.contents.focus()
    if (!r.handle.contents.isLoading() && r.handle.contents.getURL() !== '') shell?.contentPainted()
  }
  followSelected(r)
  pushRailIcons()
}

/** The window follows the selected server: its page's title, and the theme that page last set (the rail follows too). */
function followSelected(r: ViewRec): void {
  if (alive(r)) shell?.win.setTitle(r.handle.contents.getTitle() || 'ZumiBot')
  if (r.theme) applyTheme(r.theme)
}

function applyTheme(theme: ThemePref): void {
  if (nativeTheme.themeSource === theme) return
  nativeTheme.themeSource = theme // the window's 'updated' listener follows with the background
  try {
    saveLastTheme(serverFile(), theme) // the next start paints in it before the server has answered
  } catch (err) {
    console.error('saving the theme failed:', err)
  }
}

function onShortcut(s: FleetShortcut): void {
  if (s.kind === 'switch') return openManager()
  const r = views[s.index]
  if (many() && r) selectView(r)
}

/** A zoom key in any view sets one factor on every view and saves it. */
function setZoom(k: ZoomKey): void {
  zoom = nextZoom(zoom, k)
  for (const r of views) if (alive(r)) r.handle.contents.setZoomFactor(zoom)
  if (manager && !manager.webContents.isDestroyed()) manager.webContents.setZoomFactor(zoom)
  popouts?.setZoom(zoom)
  mission?.setZoom(zoom)
  try {
    saveZoom(zoomFile(), zoom)
  } catch (err) {
    console.error('saving the zoom failed:', err)
  }
}

// --- server views --------------------------------------------------------------------------------------------------

function makeView(entry: ServerEntry): ViewRec {
  const origin = serverOrigin(entry)
  const handle = createServerView({
    id: entry.id,
    origin,
    mode: runsHere(entry) ? 'local' : 'vps',
    preload: preloadFile(),
    window: () => shell?.win ?? null,
    zoom: () => zoom,
    onZoomKey: setZoom,
    many,
    onShortcut,
    onInput: () => viewInput(rec),
    onFailLoad: (info) => {
      if (info.url.startsWith('file:')) return
      showViewError(rec, loadFailure(origin, info.description))
    },
    onNavigated: (url, serverError) => viewNavigated(rec, url, serverError),
    onNavigationStart: () => viewLeaving(rec),
    onLoadingStopped: () => viewSettled(rec),
    onGone: (reason) => showViewError(rec, pageGone(reason))
  })
  const rec: ViewRec = {
    entry,
    handle,
    state: 'connecting',
    appSince: null,
    lastError: null,
    retryAt: null,
    dirty: false,
    theme: null,
    attempt: 0,
    retryTimer: null,
    removing: false,
    live: false,
    lastReport: null,
    clickRelay: createClickRelay((t) => sendTo(rec, 'desktop:notificationClick', t)),
    wakeUsable: false,
    updateDeclinedAt: null
  }
  handle.view.setBackgroundColor(windowBackground())
  // The window shows once what it will show has loaded (its page or its error page), as when it held one server.
  handle.contents.on('did-finish-load', () => {
    if (list.selected === entry.id && !manager) shell?.contentPainted()
  })
  // The rail page owns the window's own webContents, so the title follows the selected server's page by hand.
  handle.contents.on('page-title-updated', (_e, title) => {
    if (list.selected === entry.id && shell && !shell.win.isDestroyed()) shell.win.setTitle(title)
  })
  shell?.win.contentView.addChildView(handle.view)
  return rec
}

/** A server left the list: its view, its notifications and (Local) its cookie go with it. */
function disposeView(r: ViewRec): void {
  r.removing = true
  clearRetry(r)
  viewLeaving(r)
  inputClock.forget(r.entry.id)
  notifier?.closeServer(r.entry.id)
  popouts?.closeOrigin(r.handle.origin) // their server is left
  mission?.closeOrigin(r.handle.origin)
  agentCursors.closeView(r.entry.id)
  if (runsHere(r.entry)) dropCookie(r.handle.origin, r.entry.port)
  r.handle.dispose()
}

/** Makes `views` follow `list`: a view for each new server, none for a removed one, list order (views[0] is home). */
function reconcileViews(rebuild: string | null = null): ViewRec[] {
  const byId = new Map(views.map((r) => [r.entry.id, r]))
  const plan = planViews([...byId.keys()], list.servers)
  // A view's origin is fixed when it is made, so a server whose address changed gets a new one.
  const old = rebuild === null ? undefined : byId.get(rebuild)
  if (old) {
    disposeView(old)
    byId.delete(old.entry.id)
    plan.add.push(old.entry.id)
  }
  for (const id of plan.drop) disposeView(byId.get(id)!)
  const added = list.servers.filter((e) => plan.add.includes(e.id)).map((e) => makeView(e))
  for (const r of added) byId.set(r.entry.id, r)
  // Only the selected view is visible, so their z-order means nothing; the order that matters is this array's.
  views.splice(0, views.length, ...list.servers.map((e) => Object.assign(byId.get(e.id)!, { entry: e })))
  return added
}

/**
 * Every manager change goes through here: the list is saved, the views follow it, then the layout (the rail only for
 * two or more), the rail icons, the island and the relay. Returns the views it made, still to connect.
 */
function applyList(next: ServerList, rebuild: string | null = null): ViewRec[] {
  const shown = selectedRec()
  const selected = next.servers.some((s) => s.id === next.selected) ? next.selected : (next.servers[0]?.id ?? null)
  list = { ...next, selected }
  saveList()
  const added = reconcileViews(rebuild)
  listChanged()
  // A view made just now sits on top of the manager; the manager stays in front until the user leaves it.
  if (manager && shell && !shell.win.isDestroyed()) shell.win.contentView.addChildView(manager)
  const sel = selectedRec()
  if (sel && sel !== shown) followSelected(sel)
  if (!sel) {
    shell?.win.setTitle('ZumiBot')
    openManager() // the last server is gone: the first-run manager, filling the window
  }
  return added
}

/** Takes a server out of the list. */
function dropServer(id: string): void {
  fleetDropServer(id) // first: an answer on its way to it settles while the server is still known
  applyList(removeServer(list, id))
}

function viewNavigated(r: ViewRec, url: string, serverError: boolean): void {
  r.dirty = false
  r.lastReport = null // a new document reports for itself
  r.clickRelay.reset() // the new document subscribes again and signals ready
  r.wakeUsable = false // the new document reports it again
  if (isHome(r)) syncWakeUsable()
  const origin = r.handle.origin
  // Only home ends a quiet start. A proxy's 502/503 while the backend comes up is no success.
  if (isHome(r) && quiet && !serverError) {
    // The sign-in page needs the user, so the window shows it; any other page means the start worked: stay in the tray.
    if (isLoginUrl(url, origin)) {
      selectView(r)
      endQuiet(true)
    } else if (isSameOrigin(url, origin)) endQuiet(false)
  }
  const state = viewStateAt(url, origin, serverError)
  if (state === 'app' || state === 'signin') {
    clearRetry(r) // a sign-in page never retries: only the user can sign in
    if (state === 'app') r.attempt = 0
  }
  if (state) setState(r, state)
  // Set after setServers (start, add) has made the server known to the relay, so its first report counts.
  if (state === 'app') viewLive(r)
  else if (r.live) viewLeaving(r)
  viewChanged(r)
}

function clearRetry(r: ViewRec): void {
  if (r.retryTimer) clearTimeout(r.retryTimer)
  r.retryTimer = null
  r.retryAt = null
}

// A server that is not up yet (the Mac on the tailnet at login) keeps trying, so its badges and notifications come back
// by themselves. Home during a quiet start keeps today's fixed step.
function scheduleRetry(r: ViewRec): void {
  clearRetry(r)
  const plan = retryPlan(r.attempt, quiet && isHome(r))
  r.retryAt = Date.now() + plan.delay
  r.retryTimer = setTimeout(() => {
    r.retryTimer = null
    r.retryAt = null
    if (exiting || r.removing || !onErrorPage(r)) return // never reloads a page that got somewhere meanwhile
    if (syncDesktop?.isOpen()) return scheduleRetry(r) // a sync stops Local; restarting it here would race the sync
    r.attempt = plan.next
    void connectView(r)
  }, plan.delay)
}

function showViewError(r: ViewRec, error: ViewError): void {
  if (!alive(r)) return
  r.lastError = error
  viewLeaving(r)
  setState(r, 'unreachable')
  popouts?.closeOrigin(r.handle.origin) // no server behind them either
  mission?.closeOrigin(r.handle.origin)
  void r.handle.contents.loadFile(pageFile('error')).catch(() => {})
  // The network or the server may still be coming up after login: stay hidden and try again, up to the quiet window.
  if (isHome(r) && quiet && quietStep(Date.now(), quietStartedAt) === 'show') {
    selectView(r) // the window comes up on what ended the quiet start
    endQuiet(true)
  }
  scheduleRetry(r)
  viewChanged(r)
}

async function connectView(r: ViewRec, reportFailure = false): Promise<void> {
  if (exiting || r.removing) return
  if (updateHold && runsHere(r.entry)) {
    updateHold = holdAlso(updateHold, r.entry.id) // an app update needs it stopped: it connects if that ends without a restart
    return
  }
  connecting++
  try {
    // ensure() reuses a live local server: restarting it would stop replies in flight.
    const url = runsHere(r.entry) ? (await hosts.ensure(r.entry.id)).origin : r.entry.url
    if (!alive(r)) return
    const load = r.handle.contents.loadURL(url)
    if (reportFailure) await load
    else void load.catch(() => {})
  } catch (err) {
    if (err instanceof LaunchAborted) return // the user moved on while it was starting
    const msg = err instanceof Error ? err.message : String(err)
    showViewError(
      r,
      runsHere(r.entry) ? localFailure(msg, r.entry.port, portInUse(msg), err instanceof LocalRefusal) : loadFailure(r.entry.url, msg)
    )
    if (reportFailure) throw err
  } finally {
    connecting--
    showPendingSync()
  }
}

// --- server manager ------------------------------------------------------------------------------------------------

/** The manager shows over the content area (the rail stays); with no server it fills the window. */
function openManager(): void {
  if (syncDesktop?.isOpen()) {
    syncDesktop.focus()
    return
  }
  if (!shell || shell.win.isDestroyed()) return
  if (!manager) {
    const m = new WebContentsView({
      webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true, webviewTag: false, preload: preloadFile() }
    })
    lockToOrigin(m.webContents, '', () => shell?.win ?? null)
    catchShellKeys(m.webContents, { many, onZoomKey: setZoom, onShortcut })
    m.webContents.on('did-finish-load', () => {
      m.webContents.setZoomFactor(zoom)
      shell?.contentPainted() // first run: the manager is what the window shows
    })
    m.setBackgroundColor(windowBackground())
    void m.webContents.loadFile(pageFile('picker')).catch(() => {})
    manager = m
  }
  shell.win.contentView.addChildView(manager) // again when open: that raises it over the server views
  layout()
  focusContent()
}

function closeManager(): void {
  if (!manager || views.length === 0) return // first run: there is nothing to go back to
  const m = manager
  manager = null
  if (shell && !shell.win.isDestroyed()) shell.win.contentView.removeChildView(m)
  if (!m.webContents.isDestroyed()) m.webContents.close()
  layout()
  focusContent()
}

let pickingFolder = false // one folder dialog at a time
let removingHere = false // one removal at a time, as one manager row asks at a time

/**
 * Removing a server on this computer: the Local guard for that server only (its unsaved edits, its running replies and
 * processes), then it stops and leaves. A profile's data folder and vault key stay; its builds folder (a cache) goes.
 * Resolves to the error for the manager's row, or `removed` false when the user cancelled at a question; `kept` is
 * where a removed profile's chats stay.
 */
async function removeHere(id: string): Promise<{ removed: boolean; error?: string; kept?: string }> {
  if (removingHere) return { removed: false, error: 'Another server is being removed. Try again when it is done.' }
  const rec = (): ViewRec | null => {
    const r = recById(id)
    return r && runsHere(r.entry) ? r : null
  }
  const entry = rec()?.entry
  if (!entry || !runsHere(entry)) return { removed: false }
  // Named in the question, so the user knows its chats are not deleted.
  const kept = entry.kind === 'profile' ? profileDataDir(entry.claudeDir, hereWhere()) : null
  let removed = false
  let error: string | undefined
  removingHere = true
  try {
    await createRemoveLocal({
      isDirty: () => rec()?.dirty ?? false,
      askUnsaved: () => (shell && !shell.win.isDestroyed() ? askUnsavedChanges(shell.win) : Promise.resolve('cancel' as const)),
      saveBeforeClose: async () => {
        const r = rec()
        if (!r) return false
        const ok = await askSaveBeforeClose(r)
        if (!ok) selectView(r) // its editor shows why the save failed
        return ok
      },
      isLocal: () => true, // stops a launch still in flight too
      busy: () => hosts.current(id)?.busy() ?? Promise.resolve(0),
      processes: () => hosts.current(id)?.processes() ?? Promise.resolve(0),
      askRunning: async (n, processes) => {
        const opts = {
          type: 'warning' as const,
          message: removeMessage(n, processes),
          detail: kept ? `Its chats stay in ${kept}.` : undefined,
          buttons: ['Cancel', removeButton(n)],
          defaultId: 0,
          cancelId: 0
        }
        const { response } =
          shell && !shell.win.isDestroyed() ? await dialog.showMessageBox(shell.win, opts) : await dialog.showMessageBox(opts)
        return response === 1
      },
      stopLocal: async () => {
        const r = rec()
        if (r) {
          r.removing = true
          clearRetry(r)
        }
        await stopHere(id)
      },
      onStopped: () => {
        if (!rec()) return
        dropServer(id)
        removed = true
      },
      onError: (err) => {
        console.error('removing a server on this computer failed:', err)
        error = 'Could not stop the local server.'
        const r = rec()
        if (r?.removing) {
          r.removing = false // it stays in the list, so it must come back
          void connectView(r)
        }
      }
    })()
  } finally {
    removingHere = false
  }
  if (removed) {
    const builds = buildsToDelete(entry, updatesDirOf(entry, hereWhere()))
    // Best effort: a cache, and a leftover folder harms nothing.
    if (builds)
      void rm(builds, { recursive: true, force: true }).catch((err) => console.error('deleting a profile builds folder failed:', err))
  }
  return { removed, error, kept: removed && kept ? kept : undefined }
}

// --- close and quit ------------------------------------------------------------------------------------------------

function askSaveBeforeClose(r: ViewRec): Promise<boolean> {
  return new Promise((resolve) => {
    if (!alive(r)) return resolve(false)
    const finish = (ok: boolean): void => {
      clearTimeout(timer)
      ipcMain.removeListener('desktop:saveBeforeCloseResult', onResult)
      resolve(ok)
    }
    const onResult = (e: Electron.IpcMainEvent, ok: unknown): void => {
      if (fromApp(e) === r) finish(ok === true)
    }
    const timer = setTimeout(() => finish(false), SAVE_REPLY_TIMEOUT_MS)
    ipcMain.on('desktop:saveBeforeCloseResult', onResult)
    r.handle.contents.send('desktop:saveBeforeClose')
  })
}

/** Each dirty view in list order, shown while it is asked; the first that does not save keeps the window open. */
function saveDirtyViews(): Promise<boolean> {
  return saveEachDirty(
    views.filter((r) => r.dirty),
    (r) => {
      selectView(r)
      return askSaveBeforeClose(r)
    }
  )
}

// --- the desktop app's own update ------------------------------------------------------------------------------------

/** One native question about the app's update; Cancel is the default. */
async function askUpdate(message: string, button: string, detail?: string): Promise<boolean> {
  const opts = { type: 'warning' as const, message, detail, buttons: ['Cancel', button], defaultId: 0, cancelId: 0 }
  const { response } = shell && !shell.win.isDestroyed() ? await dialog.showMessageBox(shell.win, opts) : await dialog.showMessageBox(opts)
  return response === 1
}

/** A page that is not on this computer cannot open the question again at once. */
function noteDeclined(): void {
  if (updateAsker && !runsHere(updateAsker.entry)) updateAsker.updateDeclinedAt = Date.now()
}

/**
 * The version the user agreed to install, null when none was on offer. A page on this computer asks for itself, about its
 * own server's replies; for any other page the shell asks here, about every server's. install() takes only this version:
 * a page can have a check run while the rest waits.
 */
async function consentToUpdate(r: ViewRec, updater: NonNullable<typeof desktopUpdater>): Promise<string | null> {
  if (runsHere(r.entry)) {
    // Its page named its own replies only: another server's still ask in stopForUpdate before they stop.
    updateConsent = { kind: 'page', id: r.entry.id, n: (await freshBusyOf(r.entry.id)) ?? 0 }
    return updater.status().latest
  }
  const total = await freshTotalBusy()
  updateConsent = { kind: 'shell', n: total }
  const q = installQuestion(updater.status(), total)
  if (!q) return null // install() refuses it with the reason
  showMain()
  if (!(await askUpdate(q.message, q.button, q.detail))) {
    noteDeclined()
    throw new Error(CANCELLED)
  }
  return q.version
}

/** Before the installer runs: unsaved edits are saved and every server on this computer stops. Rejects when the user keeps either. */
async function stopForUpdate(): Promise<void> {
  if (syncDesktop?.isOpen()) throw new Error(SYNC_RUNNING.error)
  // A launch still in flight is stopped too, so it counts as running.
  updateHold = holdFor(hosts.active())
  const per = await freshBusyEach()
  const busy = per.reduce((a, c) => a + c.busy, 0)
  if (mustAskForUpdate(updateConsent, per)) {
    showMain() // the download took a while: the window may be in the tray by now
    if (!(await askUpdate(updateMessage(busy), 'Stop & Update'))) {
      noteDeclined()
      throw new Error('The user kept the running replies')
    }
  }
  // Edited while it downloaded. Last, since an editor on this computer has no server to save to after this.
  if (!(await saveDirtyViews())) throw new Error(UNSAVED)
  await stopAllHere()
}

/** The update did not happen: each server on this computer that ran comes back, and its view loads again. */
async function startAfterUpdate(): Promise<void> {
  const hold = updateHold
  updateHold = null
  // Still running when the stop was refused before it began: then there is nothing to bring back.
  const back = toRestart(
    hold,
    hosts.active(),
    hereRecs().map((r) => r.entry.id)
  ).flatMap((id) => recById(id) ?? [])
  if (back.length === 0) showPendingSync()
  else await Promise.all(back.map((r) => connectView(r))) // each shows its own error page, never throws
}

/** Edits made while the installer ran, in views whose server can still save them: those on this computer are stopped by now. */
function saveLateEdits(): Promise<void> {
  const late = (): ViewRec[] => views.filter((r) => r.dirty && r.live && !runsHere(r.entry))
  return saveBeforeRestart({
    dirty: () => late().length > 0,
    save: () =>
      saveEachDirty(late(), (r) => {
        selectView(r)
        return askSaveBeforeClose(r)
      }),
    settle: () => new Promise((resolve) => setTimeout(resolve, SAVED_SETTLE_MS)),
    ask: async () => {
      showMain()
      // No parent, so it blocks no window: the user can fix the editor while it waits.
      const { response } = await dialog.showMessageBox({
        type: 'warning',
        message: 'The update is installed, but your changes are not saved.',
        detail: 'Finish or fix them in the editor, then try again. Restarting now discards them.',
        buttons: ['Try again', 'Restart now'],
        defaultId: 0,
        cancelId: 0
      })
      return response === 1 ? 'restart' : 'again'
    }
  })
}

/**
 * The update is in place or its installer is waiting, so this always ends the app. app.exit asks nothing and skips
 * will-quit: what that does for the user is done here. `execPath` is what to start again; an nsis installer does it itself.
 */
async function leaveForUpdate(log: (text: string) => void, execPath?: string): Promise<void> {
  try {
    if (execPath) await saveLateEdits().catch((err) => log(`Saving before the update restart failed: ${String(err)}`))
    const quitting = exiting // the user quit meanwhile: the app must not come back
    exiting = true
    await stopAllHere().catch((err) => log(`Stopping the local servers before the update restart failed: ${String(err)}`))
    cleanupAttachmentDirs()
    if (!execPath || quitting) return
    const args = relaunchArgs(process.argv)
    if (process.platform !== 'linux') app.relaunch({ execPath, args })
    else if (!(await relaunchAfterExit(execPath, args, { pid: process.pid, env: process.env, exe: process.execPath })))
      log('The updated app could not be started again: start it by hand')
  } catch (err) {
    log(`Restarting after the update failed: ${String(err)}`)
  } finally {
    app.exit(0)
  }
}

function makeDesktopUpdater(): ReturnType<typeof createDesktopUpdater> {
  const logFile = join(resolveDataDir(process.env), UPDATE_LOG_FILE)
  const log = (text: string): void => appendLog(logFile, text)
  const { APPDIR } = process.env
  const kind = installKind({
    platform: process.platform,
    packaged: app.isPackaged,
    // Both resolved, or a linked temp folder would hide that the exe is inside its own mount.
    env: APPDIR ? { ...process.env, APPDIR: realPath(APPDIR) } : process.env,
    exePath: realPath(process.execPath),
    hasPkexec: onPath('pkexec', process.env['PATH'])
  })
  const updater = createDesktopUpdater({
    current: app.getVersion(),
    kind,
    arch: process.arch === 'arm64' ? 'arm64' : 'x64',
    dir: join(app.getPath('userData'), 'desktop-updates'),
    fetch,
    run: (cmd, args, stdin) => runInstaller(cmd, args, { logFile, detached: kind === 'nsis', stdin }),
    stopServer: stopForUpdate,
    startServer: startAfterUpdate,
    // Named for a .deb too: the running file was just replaced, so it can no longer be asked for.
    relaunch: (path) => void leaveForUpdate(log, path ?? process.execPath),
    quit: () => void leaveForUpdate(log),
    log,
    now: Date.now
  })
  updater.onStatus((s) => {
    for (const r of views) if (onAppPage(r)) sendTo(r, 'desktop:update:changed', s)
  })
  return updater
}

function registerIpc(): void {
  // The manager's calls: each answers only the manager's own main frame, and re-checks what the page sent.
  ipcMain.handle('pages:servers', (e) =>
    fromManager(e) ? managerView(list, folderRules(), (dir) => profileDataDir(dir, hereWhere())) : { servers: [], selected: null }
  )
  // The add form's folders: the default one, signed in or not, then every signed-in one, with who uses each.
  // Emails go to the manager's page only.
  ipcMain.handle('pages:accounts', (e) => {
    if (!fromManager(e)) return null
    return {
      folders: inWsl ? [] : accountChoices(folderRules(), list.servers),
      ...formPorts(list), // the default folder gets its old port back while it is free
      wsl: inWsl
    }
  })
  ipcMain.handle('pages:pickFolder', async (e) => {
    if (!fromManager(e)) return NOT_ALLOWED
    if (inWsl) return { ok: false, error: PROFILE_IN_WSL }
    if (pickingFolder) return { ok: false }
    pickingFolder = true
    try {
      const opts = { properties: ['openDirectory' as const, 'showHiddenFiles' as const], defaultPath: app.getPath('home') }
      const r = shell && !shell.win.isDestroyed() ? await dialog.showOpenDialog(shell.win, opts) : await dialog.showOpenDialog(opts)
      const dir = r.filePaths[0]
      if (r.canceled || !dir) return { ok: false }
      const folder = accountChoice(dir, folderRules(), list.servers)
      return folder ? { ok: true, folder } : { ok: false, error: folderRefusal(dir, folderRules()) }
    } finally {
      pickingFolder = false
    }
  })
  ipcMain.handle('pages:add', (e, raw: unknown) => {
    if (!fromManager(e)) return NOT_ALLOWED
    if (syncDesktop?.isOpen()) return SYNC_RUNNING
    let c: ServerChoice | null
    let label: string | undefined
    if (typeof raw === 'object' && raw !== null && (raw as { kind?: unknown }).kind === 'profile') {
      if (inWsl) return { ok: false, error: PROFILE_IN_WSL }
      // The page is not trusted: the folder and its login are checked again here.
      const req = profileRequest(raw, folderRules(), list.servers)
      if ('error' in req) return { ok: false, error: req.error }
      c = req.choice
      label = req.label
    } else {
      c = parseServerChoice(raw, { allowLoopbackHttp: allowLoopbackHttp() })
      if (!c || c.kind === 'profile') {
        const local = typeof raw === 'object' && raw !== null && (raw as { kind?: unknown }).kind === 'local'
        return { ok: false, error: local ? 'Enter a port from 1024 to 65535.' : 'Enter the server address as https://host, with no path.' }
      }
    }
    // A profile on the default folder becomes the Local entry (addServer).
    const next = addServer(list, c, { ...rules(), label })
    if ('error' in next) return { ok: false, error: next.error }
    for (const r of applyList(next)) {
      void connectView(r)
      selectView(r) // closes the manager, the first-run one too; a second server turns the rail on
    }
    return { ok: true }
  })
  ipcMain.handle('pages:rename', (e, id: unknown, label: unknown) => {
    if (!fromManager(e)) return NOT_ALLOWED
    const s = knownServer(list, id)
    if (!s) return UNKNOWN_SERVER
    const next = renameServer(list, s.id, typeof label === 'string' ? label : '')
    if ('error' in next) return { ok: false, error: next.error }
    applyList(next)
    return { ok: true }
  })
  ipcMain.handle('pages:move', (e, id: unknown, to: unknown) => {
    if (!fromManager(e)) return NOT_ALLOWED
    const s = knownServer(list, id)
    if (!s) return UNKNOWN_SERVER
    const index = moveTarget(to)
    if (index === null) return NOT_ALLOWED
    applyList(moveServer(list, s.id, index))
    return { ok: true }
  })
  ipcMain.handle('pages:remove', async (e, id: unknown) => {
    if (!fromManager(e)) return NOT_ALLOWED
    if (syncDesktop?.isOpen()) return SYNC_RUNNING // a sync stops and restarts Local itself
    const s = knownServer(list, id)
    if (!s) return UNKNOWN_SERVER
    if (s.kind === 'vps') {
      dropServer(s.id)
      return { ok: true }
    }
    // The guard and the stop are that server's only: removing one never stops another.
    const done = await removeHere(s.id) // Cancel at a question leaves it in the list, which is no error
    if (done.error) return { ok: false, error: done.error }
    // Where its chats stay: adding the same account folder again brings them back.
    return done.kept ? { ok: true, kept: done.kept } : { ok: true }
  })
  ipcMain.on('pages:closeManager', (e) => {
    if (fromManager(e)) closeManager()
  })
  ipcMain.handle('pages:localKind', (e) => (fromManager(e) ? (inWsl ? 'wsl' : 'native') : null))
  ipcMain.handle('pages:getError', (e): ErrorPageInfo | null => {
    const r = fromErrorPage(e)
    return r?.lastError ? { ...r.lastError, retryAt: r.retryAt, address: r.entry.kind === 'vps' ? r.entry.url : null } : null
  })
  // A guide page picked from a fixed list by topic, never a URL the page sends.
  ipcMain.on('pages:help', (e, topic: unknown) => {
    const url = helpUrl(topic)
    if (url && (fromErrorPage(e) || fromManager(e))) void electronShell.openExternal(url)
  })
  // A mistyped or moved address, fixed from its error page: the view is made again on the new origin.
  ipcMain.handle('pages:setUrl', (e, raw: unknown) => {
    const r = fromErrorPage(e)
    if (!r || r.entry.kind !== 'vps') return NOT_ALLOWED
    if (syncDesktop?.isOpen()) return SYNC_RUNNING
    const c = parseServerChoice({ kind: 'vps', url: raw }, { allowLoopbackHttp: allowLoopbackHttp() })
    if (c?.kind !== 'vps') return { ok: false, error: 'Enter the server address as https://host, with no path.' }
    const next = setServerUrl(list, r.entry.id, c.url)
    if ('error' in next) return { ok: false, error: next.error }
    for (const made of applyList(next, r.entry.id)) {
      void connectView(made)
      selectView(made)
    }
    return { ok: true }
  })
  // Port in use: the Local server moves to another port from its error page. Its origin changes, so the view is made
  // again; nothing runs on the old port (it never started), so no reply is cut off.
  ipcMain.handle('pages:setPort', (e, raw: unknown) => {
    const r = fromErrorPage(e)
    // A launch in flight counts as running: it could come up on the old port.
    if (!r || !runsHere(r.entry) || r.lastError?.kind !== 'port' || hosts.active().includes(r.entry.id)) return NOT_ALLOWED
    if (syncDesktop?.isOpen()) return SYNC_RUNNING
    const c = parseServerChoice({ kind: 'local', port: raw }, { allowLoopbackHttp: allowLoopbackHttp() })
    if (c?.kind !== 'local') return { ok: false, error: 'Enter a port from 1024 to 65535.' }
    const next = setLocalPort(list, r.entry.id, c.port)
    if ('error' in next) return { ok: false, error: next.error }
    for (const made of applyList(next, r.entry.id)) {
      void connectView(made)
      selectView(made)
    }
    return { ok: true }
  })
  ipcMain.on('pages:retry', (e) => {
    const r = fromErrorPage(e)
    if (!r || syncDesktop?.isOpen()) return
    clearRetry(r)
    r.attempt = 0 // the button retries now and starts the wait over
    void connectView(r)
  })
  ipcMain.on('pages:switch', (e) => {
    if (fromErrorPage(e) || fromManager(e)) openManager()
  })

  // Fleet calls: each answers only a server view's main frame on its own origin, and re-checks what the page sent.
  ipcMain.on('fleet:report', (e, raw: unknown) => {
    const r = fromAppMain(e)
    if (!r) return
    const before = relay.counts(r.entry.id)
    if (!relay.report(r.entry.id, raw)) return
    r.lastReport = raw
    if (!sameCounts(before, relay.counts(r.entry.id))) pushRailIcons()
  })
  ipcMain.on('fleet:ready', (e) => {
    const r = fromAppMain(e)
    if (!r) return
    if (isHome(r)) relay.homeLoaded()
    sendTo(r, 'fleet:serverCount', views.length)
  })
  ipcMain.handle('fleet:answer', (e, serverId: unknown, key: unknown, answer: unknown) => {
    const r = fromAppMain(e)
    if (!r || !r.live) return NOT_ALLOWED
    const refusal = fleetRefusal({
      kind: 'answer',
      senderId: r.entry.id,
      homeId: list.servers[0]?.id ?? null,
      selectedId: list.selected,
      lastInputAt: inputClock.last(r.entry.id),
      now: Date.now(),
      serverId,
      known: (id) => recById(id) !== null,
      key,
      answer
    })
    if (refusal) return { ok: false, error: refusal }
    // fleetRefusal has checked all three; these only narrow the types.
    const k = checkFleetKey(key)
    const a = checkFleetAnswer(answer)
    if (typeof serverId !== 'string' || k === null || a === null) return { ok: false, error: 'Invalid answer.' }
    return broker.ask(serverId, k, a)
  })
  ipcMain.on('fleet:answerResult', (e, reqId: unknown, raw: unknown) => {
    const r = fromAppMain(e)
    if (r) broker.settle(r.entry.id, reqId, raw) // only a request that went to this server can settle
  })
  ipcMain.on('fleet:open', (e, serverId: unknown, raw: unknown) => {
    const r = fromAppMain(e)
    if (!r || !r.live) return
    const refusal = fleetRefusal({
      kind: 'open',
      senderId: r.entry.id,
      homeId: list.servers[0]?.id ?? null,
      selectedId: list.selected,
      lastInputAt: inputClock.last(r.entry.id),
      now: Date.now(),
      serverId,
      known: (id) => recById(id) !== null
    })
    const target = refusal === null ? parseFleetOpenTarget(raw) : null // the preload forwards it unchecked
    const owner = target && typeof serverId === 'string' ? recById(serverId) : null
    if (!target || !owner) return
    selectView(owner)
    showMain()
    // Only its app page listens; on its sign-in or error page, selecting it is all that can be done.
    if (owner.live) sendTo(owner, 'fleet:openTarget', target)
  })

  ipcMain.on('rail:ready', (e) => {
    if (fromRail(e)) pushRailIcons()
  })
  ipcMain.on('rail:select', (e, id: unknown) => {
    if (!fromRail(e) || typeof id !== 'string') return
    const r = recById(id)
    if (r) selectView(r)
  })
  ipcMain.on('rail:manager', (e) => {
    if (fromRail(e)) openManager()
  })

  ipcMain.on('desktop:switchServer', (e) => {
    if (fromApp(e)) openManager()
  })
  ipcMain.on('desktop:sync', (e) => {
    if (fromAppMain(e)) syncDesktop?.open()
  })
  // What the user shared last from this page (a window is grabbed at the click, a screen counts down).
  ipcMain.handle('desktop:screenSourceKind', (e) => (fromAppMain(e) ? (displayMedia?.kindFor(e.sender) ?? 'unknown') : 'unknown'))
  ipcMain.on('desktop:setEditorDirty', (e, dirty: unknown) => {
    const r = fromApp(e)
    if (r) r.dirty = dirty === true
  })
  ipcMain.on('desktop:setTheme', (e, theme: unknown) => {
    const r = fromApp(e)
    if (!r || !isThemePref(theme)) return
    r.theme = theme
    // A hidden server's page must not repaint the window under the one the user is looking at: it waits for selectView.
    if (r.entry.id === list.selected) applyTheme(theme)
  })
  ipcMain.on('desktop:notify', (e, raw: unknown) => {
    const r = fromApp(e)
    if (!r || !notifier) return
    const n = checkDesktopNotification(raw)
    if (n) notifier.show(r.entry.id, { ...n, title: notificationTitle(n.title, many() ? r.entry.label : null) })
  })
  ipcMain.on('desktop:closeNotifications', (e, chatId: unknown, waitingOnly: unknown) => {
    const r = fromApp(e)
    if (!r || !notifier || typeof chatId !== 'string' || chatId.length > 200 || typeof waitingOnly !== 'boolean') return
    notifier.close(r.entry.id, chatId, waitingOnly)
  })
  ipcMain.on('desktop:closeNotificationTag', (e, tag: unknown) => {
    const r = fromApp(e)
    if (!r || !notifier || typeof tag !== 'string' || tag === '' || tag.length > 200) return
    notifier.closeTag(r.entry.id, tag)
  })
  // Only the page of a server on this computer: its agents act on this screen; a VPS agent has none here.
  ipcMain.on('desktop:agentCursor', (e, raw: unknown) => {
    const r = fromAppMain(e)
    if (!r || !runsHere(r.entry)) return
    const c = parseDesktopCursor(raw)
    if (c) agentCursors.show(r.entry.id, c)
  })
  // The desktop app's own update. Any server's page may ask: it is this app's, whichever server it shows.
  ipcMain.handle('desktop:update:status', (e): DesktopUpdateStatus => {
    if (!fromAppMain(e) || !desktopUpdater) throw new Error('Not allowed.')
    return desktopUpdater.status()
  })
  ipcMain.handle('desktop:update:check', (e): DesktopUpdateStatus | Promise<DesktopUpdateStatus> => {
    if (!fromAppMain(e) || !desktopUpdater) throw new Error('Not allowed.')
    return app.isPackaged ? desktopUpdater.check() : desktopUpdater.status()
  })
  ipcMain.handle('desktop:update:install', async (e): Promise<void> => {
    const r = fromAppMain(e)
    if (!r || !desktopUpdater) throw new Error('Not allowed.')
    if (syncDesktop?.isOpen()) throw new Error(SYNC_RUNNING.error)
    if (desktopInstalling) throw new Error(ALREADY_UPDATING) // also keeps it to one dialog at a time
    if (!runsHere(r.entry) && recentlyDeclined(r.updateDeclinedAt, Date.now())) throw new Error(DECLINED)
    desktopInstalling = true
    updateAsker = r
    try {
      const agreed = await consentToUpdate(r, desktopUpdater)
      if (!(await saveDirtyViews())) throw new Error(UNSAVED) // the restart would lose them
      await desktopUpdater.install(agreed)
    } finally {
      updateAsker = null
      desktopInstalling = false
    }
  })
  // A card waits to act on this screen: the agent is stuck until the user answers, so the app comes forward on that chat.
  ipcMain.on('desktop:agentApproval', (e, raw: unknown) => {
    const r = fromAppMain(e)
    const chatId = parseChatId(raw)
    if (!r || !runsHere(r.entry) || !chatId) return
    selectView(r)
    showMain('bring')
    r.clickRelay.click(chatId, null)
  })
  ipcMain.on('desktop:notificationClickReady', (e) => {
    fromAppMain(e)?.clickRelay.ready()
  })
  // The system folder dialog for a server on this computer; null tells the page to show its own picker instead.
  let appPickingFolder = false
  ipcMain.handle('desktop:pickFolder', async (e, start: unknown) => {
    const r = fromAppMain(e)
    if (!r || !nativeFolderAllowed(runsHere(r.entry), inWsl) || !shell || shell.win.isDestroyed()) return null
    if (appPickingFolder) return { path: null } // one dialog at a time; a second ask counts as cancelled
    appPickingFolder = true
    try {
      const res = await dialog.showOpenDialog(shell.win, {
        title: 'Choose a folder',
        defaultPath: dialogStart(start, app.getPath('home')),
        properties: ['openDirectory', 'createDirectory', 'dontAddToRecent']
      })
      return { path: res.canceled ? null : (res.filePaths[0] ?? null) }
    } finally {
      appPickingFolder = false
    }
  })
  ipcMain.handle('desktop:openAttachment', (e, url: unknown, name: unknown) => {
    const r = fromApp(e)
    return r && typeof url === 'string' && typeof name === 'string' ? openAttachment(url, name, r.handle.origin) : false
  })

  // Chat popouts: a server's page asks for one on its own origin; a popout pins itself, sends the user back to its
  // server's view, opens attachments and recolours its window buttons. Nothing else reaches the shell from a popout.
  ipcMain.on('desktop:openChatWindow', (e, raw: unknown) => {
    const r = fromAppMain(e)
    const chatId = cleanChatId(raw)
    if (r && chatId) popouts?.open(r.handle.origin, chatId)
  })
  ipcMain.handle('popout:screenSourceKind', (e) => (fromPopout(e) ? (displayMedia?.kindFor(e.sender) ?? 'unknown') : 'unknown'))
  ipcMain.handle('popout:pin', (e, on: unknown): boolean => {
    const p = fromPopout(e)
    if (!p || typeof on !== 'boolean') return false
    p.win.setAlwaysOnTop(on, 'floating')
    return p.win.isAlwaysOnTop()
  })
  // The popout names an app path (another chat, Settings, a workflow run) or nothing: its server's view is selected and,
  // on its app page, the page moves there itself (through its unsaved-changes guard, as Back does).
  ipcMain.on('popout:openMain', (e, raw: unknown) => {
    const p = fromPopout(e)
    const path = raw === null ? null : safeOpenPath(raw)
    if (!p || (raw !== null && path === null)) return
    const r = recByOrigin(p.origin)
    if (r) selectView(r)
    showMain('bring')
    if (path && r && onAppPage(r)) sendTo(r, 'desktop:openPath', path)
  })
  ipcMain.handle('popout:openAttachment', (e, url: unknown, name: unknown) => {
    const p = fromPopout(e)
    return p && typeof url === 'string' && typeof name === 'string' ? openAttachment(url, name, p.origin) : false
  })
  ipcMain.on('popout:titleBar', (e, color: unknown, symbols: unknown) => {
    const p = fromPopout(e)
    const c = cleanHexColor(color)
    const s = cleanHexColor(symbols)
    if (p && c && s) setPopoutTitleBar(p.win, c, s)
  })

  // Mission Control's pop-out window: only a server's app page opens it, and it belongs to that server. Its own page
  // asks for a chat: that server's view is selected, the main window comes forward and the chat opens there.
  ipcMain.on('mission:open', (e) => {
    const r = fromAppMain(e)
    if (r) mission?.open(r.handle.origin, runsHere(r.entry) ? 'local' : 'vps')
  })
  ipcMain.on('mission:openChat', (e, raw: unknown) => {
    const origin = mission?.senderOrigin(e) ?? null
    const r = origin ? recByOrigin(origin) : null
    const chatId = parseChatId(raw)
    if (!r || !chatId) return
    selectView(r)
    showMain('bring') // Mission Control is how the user stays where they work, like the island
    const path = safeOpenPath(`${CHAT_PREFIX}${encodeURIComponent(chatId)}`)
    if (path && onAppPage(r)) sendTo(r, 'desktop:openPath', path)
  })

  // The island's Settings controls: the strip's agents per server (keyed by the sender's origin) and the login entry.
  ipcMain.handle('desktop:islandGet', (e): IslandSettings => {
    const r = fromAppMain(e)
    if (!r) throw new Error('Not allowed.')
    return islandSettings(r.handle.origin)
  })
  ipcMain.handle('desktop:islandSet', (e, patch: unknown): IslandSettings => {
    const r = fromAppMain(e)
    if (!r) throw new Error('Not allowed.')
    const origin = r.handle.origin
    const p = typeof patch === 'object' && patch !== null && !Array.isArray(patch) ? (patch as Record<string, unknown>) : null
    if (!p) throw new Error('Invalid settings.')
    const agents = p['agents'] === undefined ? undefined : cleanAgentList(p['agents'])
    if (agents === null) throw new Error('Invalid agents.')
    if (p['startAtLogin'] !== undefined && typeof p['startAtLogin'] !== 'boolean') throw new Error('Invalid start at login.')
    const startAtLogin = p['startAtLogin'] as boolean | undefined
    if (p['liveListening'] !== undefined && typeof p['liveListening'] !== 'boolean') throw new Error('Invalid live listening.')
    const liveListening = p['liveListening'] as boolean | undefined
    const before = loadIslandPrefs(islandFile())
    // Each shortcut: null turns it off, a string must be a valid accelerator, and the two must differ.
    const keys = planHotkeys(p, before)
    let next = agents ? withAgents(before, origin, agents) : before
    if (startAtLogin !== undefined) next = { ...next, startAtLogin }
    if (liveListening !== undefined) next = { ...next, liveListening }
    // A shortcut another app holds is not saved: the old ones come back and the result says so.
    if (!applyHotkeys({ voice: voiceHotkey ?? NO_HOTKEY, show: showHotkey ?? NO_HOTKEY }, before, keys)) {
      return { ...islandSettings(origin), ok: false }
    }
    next = { ...next, ...keys }
    try {
      saveIslandPrefs(islandFile(), next)
    } catch (err) {
      console.error('saving the island settings failed:', err)
      applyHotkeys({ voice: voiceHotkey ?? NO_HOTKEY, show: showHotkey ?? NO_HOTKEY }, keys, before)
      throw new Error('Could not save the island settings.')
    }
    if (next.startAtLogin !== before.startAtLogin) applyAutostart(next.startAtLogin)
    if (next.liveListening !== before.liveListening) {
      live?.setSetting(next.liveListening)
      refreshTray()
    }
    island?.agentsChanged()
    return islandSettings(origin)
  })
  ipcMain.on('desktop:wakeUsable', (e, usable: unknown) => {
    const r = fromAppMain(e)
    if (!r || typeof usable !== 'boolean') return
    r.wakeUsable = usable
    if (isHome(r)) syncWakeUsable()
  })
  ipcMain.on('desktop:islandRename', (e, from: unknown, to: unknown) => {
    const r = fromAppMain(e)
    if (!r) return
    const names = cleanAgentList([from, to])
    if (!names || names.length !== 2) return // not two different, valid names
    const before = loadIslandPrefs(islandFile())
    const next = renameAgentIn(before, r.handle.origin, names[0]!, names[1]!)
    if (next === before) return
    try {
      saveIslandPrefs(islandFile(), next)
    } catch (err) {
      console.error('saving the island settings failed:', err)
      return
    }
    island?.agentsChanged()
  })
}

/** Packaged builds carry the engine and the model under resources (the installer puts them there); a dev run reads the repo's. */
function wakeListenerOptions(): Omit<Parameters<typeof startWakeListener>[0], 'on'> {
  const common = { pagePath: WAKE_PAGE, preload: join(__dirname, '../preload/index.js'), processPath: join(__dirname, 'wakeProcess.js') }
  if (app.isPackaged) {
    return { ...common, sherpaDir: join(process.resourcesPath, 'sherpa-onnx'), modelDir: join(process.resourcesPath, 'wake'), debug: false }
  }
  return {
    ...common,
    sherpaDir: dirname(require.resolve('sherpa-onnx/package.json')),
    modelDir: join(app.getAppPath(), 'wake'),
    debug: process.env['ZUMIBOT_WAKE_DEBUG'] === '1'
  }
}

async function start(): Promise<void> {
  // macOS 13+ login items take no arguments, so --hidden never arrives there; the system says it started us instead.
  if (process.platform === 'darwin' && app.isPackaged && app.getLoginItemSettings().wasOpenedAtLogin) quiet = true
  // No default menu: Ctrl+R / Force Reload would drop unsaved editor edits and DevTools would be reachable. A Mac needs
  // one for its Edit shortcuts and Cmd+Q, so it gets a minimal one (appMenu.ts).
  Menu.setApplicationMenu(
    process.platform === 'darwin' ? Menu.buildFromTemplate(macMenuTemplate({ appName: app.name, quit: requestQuit })) : null
  )
  // A remote page runs in this app: it gets the clipboard and, for dictation, the microphone, nothing else. Each view
  // and each popout asks for its own server's origin; any other webContents (the island) is held to home's, the server
  // it shows. The hidden wake page (a file: page of the shell's own) gets audio capture too, matched on its exact URL.
  const wakeUrl = pathToFileURL(WAKE_PAGE).href
  const originFor = (wc: Electron.WebContents | null): string | null =>
    (wc && (views.find((r) => r.handle.contents === wc)?.handle.origin ?? popouts?.find(wc)?.origin)) ?? homeRec()?.handle.origin ?? null
  session.defaultSession.setPermissionRequestHandler((wc, permission, cb, details) => {
    const origin = originFor(wc)
    const mediaTypes = 'mediaTypes' in details ? details.mediaTypes : undefined
    // Screen sharing has its own rule (main frame, no audio) and its consent is the picker: Electron raises this for
    // getDisplayMedia and for getUserMedia's chromeMediaSource (which would capture with no picker), so it is granted only
    // after the user picks a source in the shell's picker. The camera stays refused below.
    if (permission === 'display-capture') {
      if (!displayMedia) cb(false)
      else displayMedia.permission(wc, { ...details, mediaTypes }, cb)
      return
    }
    const media = { mediaTypes }
    cb(
      (origin !== null && isPermissionAllowed(permission, details.requestingUrl, origin, media)) ||
        isWakeMediaAllowed(permission, details.requestingUrl, wakeUrl, media)
    )
  })
  // A file: page's requestingOrigin is a bare "file://", so the wake page is matched on the full requesting URL here.
  session.defaultSession.setPermissionCheckHandler((wc, permission, requestingOrigin, details) => {
    const origin = originFor(wc)
    return (
      (origin !== null && isPermissionAllowed(permission, requestingOrigin, origin, { mediaType: details.mediaType })) ||
      isWakeMediaAllowed(permission, details.requestingUrl ?? '', wakeUrl, { mediaType: details.mediaType })
    )
  })
  // The page's getDisplayMedia (a chat card's click): Electron needs a handler, and X11 has no picker of its own. A
  // server view's picker is modal to the main window, a popout's to itself; the island is a click-through strip, so its
  // picker is not parented to it (screenPicker.ts).
  const picker = createScreenPicker()
  displayMedia = createDisplayMedia({
    origin: (wc) => originFor(wc) ?? '',
    windowOf: (frame) => webContents.fromFrame(frame) ?? null,
    getSources: captureSources,
    own: ownWindows,
    wayland: isWaylandPortal(process.env),
    pick: (wc, list) => {
      const inView = views.some((r) => r.handle.contents === wc)
      const parent = inView ? shell?.win : popouts?.find(wc)?.win
      return picker.open(parent && !parent.isDestroyed() ? parent : null, list)
    }
  })
  session.defaultSession.setDisplayMediaRequestHandler((request, cb) => displayMedia?.handle(request, cb))
  desktopDark = process.platform === 'linux' ? readPortalPrefersDark() : Promise.resolve(null)
  nativeTheme.themeSource = loadLastTheme(serverFile()) ?? 'system'
  syncDesktop = createDesktopSync({
    parent: () => shell?.win ?? null,
    available: () => connecting === 0 && !updateHold && syncAllowed(views.map((r) => r.entry.kind)),
    settingsFile: join(app.getPath('userData'), 'sync.env'),
    developmentConfig: app.isPackaged ? undefined : join(app.getAppPath(), '../zumi-bot-server/deploy/deploy.env'),
    // Sync pauses the Local server only, so only the Local view's edits matter.
    isDirty: () => defaultRec()?.dirty ?? false,
    askUnsaved: askUnsavedChanges,
    save: () => {
      const r = defaultRec()
      if (!r) return Promise.resolve(false)
      selectView(r)
      return askSaveBeforeClose(r)
    },
    busy: () => defaultServer()?.busy() ?? Promise.resolve(0),
    pause: stopDefault,
    restore: async () => {
      const r = defaultRec()
      if (r) await connectView(r, true)
    }
  })
  createNotifier()
  popouts = createPopoutHost({
    preload: join(__dirname, '../preload/index.js'),
    stateFile: join(app.getPath('userData'), 'popout-state.json'),
    zoom: () => zoom,
    onZoomKey: setZoom,
    anchor: () => (shell && !shell.win.isDestroyed() && shell.win.isVisible() && !shell.win.isMinimized() ? shell.win.getBounds() : null)
  })
  mission = createMissionHost({
    preload: join(__dirname, '../preload/index.js'),
    boundsFile: join(app.getPath('userData'), 'mission-window.json'),
    zoom: () => zoom
  })
  desktopUpdater = makeDesktopUpdater()
  registerIpc()
  island = createIslandHost({
    hitTest: process.platform === 'darwin' ? 'cursor' : 'shape',
    prefsFile: islandFile(),
    preload: join(__dirname, '../preload/index.js'),
    area: () => screen.getPrimaryDisplay().workArea,
    openMain: openMainAt,
    openAttachment,
    quitting: () => exiting,
    screenSourceKind: (wc) => displayMedia?.kindFor(wc) ?? 'unknown'
  })
  // Register-time failures (another app holds it, no X11 grab) only lose the shortcut; Settings shows it again on a change.
  voiceHotkey = createVoiceHotkey({
    register: (acc, cb) => globalShortcut.register(acc, cb),
    unregister: (acc) => globalShortcut.unregister(acc),
    onPress: () => {
      live?.cancelCapture() // the shortcut during a wake capture cancels it; then it acts as ever (a wake-started talk stops)
      island?.voicePress()
    }
  })
  live = createLiveListening({
    island,
    listener: startWakeListener,
    listenerOptions: wakeListenerOptions(),
    power: powerMonitor,
    platform: process.platform,
    now: Date.now,
    onStatus: (s) => console.log(`live listening: ${s}`) // a state name, never audio or text
  })
  showHotkey = createVoiceHotkey({
    register: (acc, cb) => globalShortcut.register(acc, cb),
    unregister: (acc) => globalShortcut.unregister(acc),
    onPress: showFromShortcut
  })
  const prefs = loadIslandPrefs(islandFile())
  if (!voiceHotkey.set(prefs.voiceHotkey).ok) console.error('the voice shortcut could not be registered; another app may hold it')
  if (!showHotkey.set(prefs.showHotkey).ok) console.error('the show shortcut could not be registered; another app may hold it')
  applyAutostart(prefs.startAtLogin)
  createTray()
  live.setSetting(prefs.liveListening) // starts only once home is connected and its page reports wake support
  zoom = loadZoom(zoomFile())
  list = loadServerList(serverFile(), { allowLoopbackHttp: allowLoopbackHttp(), ...rules() })
  // A v1 file reads with fresh random ids each time until it is written back as v2.
  if (list.servers.length > 0) saveList()
  // First run, or `--switch-server`: the manager needs the user, so a login start shows the window for it.
  const wantManager = list.servers.length === 0 || wantsSwitchServer(process.argv)
  if (wantManager) quiet = false
  shell = createWindow({
    stateFile: join(app.getPath('userData'), 'window-state.json'),
    railPage: pageFile('rail'),
    desktopDark,
    getState: () => {
      const t = polls.totals() // quitting stops every server on this computer, so all of their replies ask
      return { editorDirty: views.some((r) => r.dirty), runningCount: t.busy, processCount: t.processes }
    },
    saveBeforeClose: saveDirtyViews,
    stopAll: stopAllHere,
    refreshState: () => polls.refreshAll(),
    canClose: () => {
      if (!syncDesktop?.isOpen()) return true
      syncDesktop.focus()
      return false
    },
    many,
    onShortcut,
    startHidden: quiet,
    shouldHide: () => !quitRequested,
    onQuitCancelled: () => {
      quitRequested = false
      exiting = false // a cancelled window close cancels the quit with it
    }
  })
  const win = shell.win
  win.on('closed', () => {
    if (quitRequested) app.quit()
  })
  // Views do not follow the window by themselves.
  win.on('resize', layout)
  win.on('maximize', layout)
  win.on('unmaximize', layout)
  win.on('enter-full-screen', layout)
  win.on('leave-full-screen', layout)
  win.on('focus', focusContent)
  nativeTheme.on('updated', () => {
    const bg = windowBackground()
    for (const r of views) r.handle.view.setBackgroundColor(bg)
    manager?.setBackgroundColor(bg)
  })
  // Every server at once, so each one's badges and notifications work from launch; only the selected one shows.
  reconcileViews()
  listChanged()
  for (const r of views) void connectView(r)
  if (wantManager) openManager()
  showPendingSync()
  if (app.isPackaged) void desktopUpdater.check() // and from then on by its own timer; a dev run never asks
}

// Before anything reads userData: settings saved while the shell was still called ClaudeBot.
try {
  const copied = migrateLegacyShell({
    appData: app.getPath('appData'),
    userData: app.getPath('userData'),
    autostartDir: dirname(autostartFile(process.env, app.getPath('home')))
  })
  if (copied.length) console.log(`Copied ${copied.join(', ')} from ${LEGACY_APP_DIR} (ClaudeBot is now ZumiBot).`)
} catch (err) {
  console.error('Could not copy the ClaudeBot settings:', err instanceof Error ? err.message : String(err))
}

// Taken before anything starts: a second instance would otherwise start a second local server on the same data.
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // Windows shows toasts only for an app with an AppUserModelID; the installer's shortcut carries this same one.
  if (process.platform === 'win32') app.setAppUserModelId('com.mhdaljuboori.zumibot')
  // macOS: a click on the Dock icon of a running app is this, not a second launch; the window may be hidden to the tray.
  app.on('activate', () => {
    if (shell && !shell.win.isDestroyed()) showMain()
  })
  app.on('second-instance', (_e, argv) => {
    if (wantsSync(argv)) pendingSync = true
    if (!shell || shell.win.isDestroyed()) return
    if (!wantsHidden(argv)) showMain() // a login entry started twice must not pop the window up
    if (wantsSync(argv)) showPendingSync()
    else if (wantsSwitchServer(argv)) openManager()
  })
  app
    .whenReady()
    .then(start)
    .catch((err: unknown) => {
      dialog.showErrorBox('ZumiBot failed to start', err instanceof Error ? err.message : String(err))
      app.quit()
    })
}

// The tray keeps the app alive with no window; only a requested quit ends it.
app.on('window-all-closed', () => {
  if (quitRequested) app.quit()
})

app.on('before-quit', (e) => {
  if (syncDesktop?.active()) {
    e.preventDefault()
    syncDesktop.focus()
    return
  }
  if (quitRequested) {
    exiting = true
    return
  }
  // A quit from anywhere (logout, app.quit()) still goes through the main window's close checks.
  quitRequested = true
  if (shell && !shell.win.isDestroyed()) {
    e.preventDefault()
    shell.win.close()
    return
  }
  exiting = true
})

// Whatever way the app ends, the local server it started (or is still starting) goes with it.
let quitting = false
app.on('will-quit', (e) => {
  exiting = true
  desktopUpdater?.dispose()
  voiceHotkey?.dispose()
  voiceHotkey = null
  showHotkey?.dispose()
  showHotkey = null
  live?.dispose()
  live = null
  island?.dispose()
  island = null
  popouts?.closeAll()
  agentCursors.closeAll()
  mission?.closeAll()
  mission = null
  tray?.destroy()
  tray = null
  try {
    notifier?.closeAll()
  } catch {
    // never block quit
  }
  cleanupAttachmentDirs()
  if (quitting) return
  quitting = true
  e.preventDefault()
  // A macrotask: with no server to stop this settles while Electron still handles will-quit, and a quit then is ignored.
  void stopAllHere().finally(() => setImmediate(() => app.quit()))
})
