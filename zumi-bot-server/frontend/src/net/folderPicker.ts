import type { DirListing } from '@zumibot/shared/types'

export interface PickerState {
  path: string
  parent: string | null
  dirs: string[]
  selected: string | null
  showHidden: boolean
  loading: boolean
  loaded: boolean // a listing has arrived at least once (a failure before that falls back to home)
  shown: string | null // the folder the list shows: a failed move goes back to it
  error: string | null
  notice: string | null // a move that failed; unlike `error` it leaves Use working, since the list is still a real folder
  query: string // the search box: filters the list, or is a path to go to
  creating: boolean
  newName: string
  newError: string | null
  result: string | null // set by 'use': the folder chosen
}

export type PickerAction =
  | { type: 'navigate'; path: string }
  | { type: 'up' }
  | { type: 'loaded'; listing: DirListing }
  | { type: 'loadFailed'; error: string }
  | { type: 'loadedFallback'; listing: DirListing; error: string }
  | { type: 'select'; name: string }
  | { type: 'toggleHidden' }
  | { type: 'query'; text: string }
  | { type: 'newStart' }
  | { type: 'newCancel' }
  | { type: 'newName'; name: string }
  | { type: 'newFailed'; error: string }
  | { type: 'use' }

export const initialPicker = (path: string): PickerState => ({
  path,
  parent: null,
  dirs: [],
  selected: null,
  showHidden: false,
  loading: true,
  loaded: false,
  shown: null,
  error: null,
  notice: null,
  query: '',
  creating: false,
  newName: '',
  newError: null,
  result: null
})

const go = (s: PickerState, path: string): PickerState => ({
  ...s,
  path,
  selected: null,
  loading: true,
  error: null,
  notice: null,
  query: '',
  creating: false,
  newName: '',
  newError: null
})

export function folderPickerReducer(s: PickerState, a: PickerAction): PickerState {
  switch (a.type) {
    case 'navigate':
      return go(s, a.path)
    case 'up':
      return s.parent === null ? s : go(s, s.parent)
    case 'loaded':
      return {
        ...s,
        path: a.listing.path,
        parent: a.listing.parent,
        dirs: a.listing.dirs,
        selected: null,
        loading: false,
        loaded: true,
        shown: a.listing.path,
        error: null
      }
    case 'loadFailed':
      // Stay in the folder the list shows (a typed path that is not there, a folder gone meanwhile)
      if (s.shown !== null && s.error === null) return { ...s, path: s.shown, loading: false, notice: a.error }
      return { ...s, loading: false, loaded: true, error: a.error }
    case 'loadedFallback':
      return {
        ...s,
        path: a.listing.path,
        parent: a.listing.parent,
        dirs: a.listing.dirs,
        selected: null,
        loading: false,
        loaded: true,
        shown: a.listing.path,
        error: a.error
      }
    case 'select':
      return { ...s, selected: a.name }
    case 'toggleHidden':
      return { ...s, showHidden: !s.showHidden }
    case 'query': {
      const next = { ...s, query: a.text, notice: null }
      // A selection the search hides would still be what Use picks: drop it
      return next.selected !== null && !visibleDirs(next).includes(next.selected) ? { ...next, selected: null } : next
    }
    case 'newStart':
      return { ...s, creating: true, newName: '', newError: null }
    case 'newCancel':
      return { ...s, creating: false, newName: '', newError: null }
    case 'newName':
      return { ...s, newName: a.name, newError: null }
    case 'newFailed':
      return { ...s, newError: a.error }
    case 'use':
      return s.loading || s.error !== null ? s : { ...s, result: s.selected === null ? s.path : joinPath(s.path, s.selected) } // the highlighted folder wins, like the native dialog
  }
}

/**
 * The folders the list shows: hidden ones only with Show hidden (or when the search itself starts with a dot), narrowed
 * by the search, names that start with it first.
 */
export function visibleDirs(s: PickerState): string[] {
  const q = isTypedPath(s.query) ? '' : s.query.trim().toLowerCase()
  const shown = s.dirs.filter((d) => (s.showHidden || !d.startsWith('.') || q.startsWith('.')) && d.toLowerCase().includes(q))
  if (!q) return shown
  return [...shown.filter((d) => d.toLowerCase().startsWith(q)), ...shown.filter((d) => !d.toLowerCase().startsWith(q))]
}

// The server may run on Windows, whose paths are `C:\x\y` (or `\\host\share\x`), not `/x/y`.
const isWindowsPath = (p: string): boolean => /^[A-Za-z]:([\\/]|$)/.test(p) || p.startsWith('\\\\')

/** Breadcrumb segments of an absolute path, each with the path it navigates to. */
export function crumbs(path: string): { name: string; path: string }[] {
  if (!isWindowsPath(path)) {
    const out = [{ name: '/', path: '/' }]
    let acc = ''
    for (const part of path.split('/').filter(Boolean)) {
      acc += `/${part}`
      out.push({ name: part, path: acc })
    }
    return out
  }
  const parts = path.split(/[\\/]+/).filter(Boolean)
  const unc = path.startsWith('\\\\')
  const root = unc ? `\\\\${parts.slice(0, 2).join('\\')}` : `${parts[0]}\\`
  const out = [{ name: unc ? root : parts[0], path: root }]
  let acc = root
  for (const part of parts.slice(unc ? 2 : 1)) {
    acc = acc.endsWith('\\') ? `${acc}${part}` : `${acc}\\${part}`
    out.push({ name: part, path: acc })
  }
  return out
}

export function joinPath(parent: string, name: string): string {
  const sep = isWindowsPath(parent) ? '\\' : '/'
  return parent.endsWith(sep) || parent.endsWith('/') ? `${parent}${name}` : `${parent}${sep}${name}`
}

/** What the search box holds is a path to go to, not a search: it starts at a root, a drive or home. */
export const isTypedPath = (text: string): boolean => /^\s*["']?\s*([/\\~]|[A-Za-z]:)/.test(text)

/** The folder a typed path names, from the folder shown; null when there is nothing to go to. */
export function typedPath(input: string, current: string): string | null {
  let p = input.trim()
  if (/^(["']).*\1$/.test(p)) p = p.slice(1, -1).trim() // Windows' "Copy as path" puts quotes around it
  if (!p) return null
  if (/^[A-Za-z]:$/.test(p)) return `${p}\\` // a bare `C:` means the drive's folder last used there, not its root
  return isTypedPath(p) ? p : joinPath(current, p)
}

/** What Enter in the search box does: go to a typed path, open the selected or first match, else use the folder shown. */
export function searchEnter(s: PickerState): PickerAction | null {
  if (isTypedPath(s.query)) {
    const path = typedPath(s.query, s.path)
    return path === null ? null : { type: 'navigate', path }
  }
  if (!s.query.trim()) return { type: 'use' }
  const dirs = visibleDirs(s)
  const name = s.selected !== null && dirs.includes(s.selected) ? s.selected : dirs[0]
  return name === undefined ? null : { type: 'navigate', path: joinPath(s.path, name) }
}

/** Index the list's arrow/Home/End key moves to, or null when the key is not a list key. */
export function listKeyIndex(key: string, current: number, count: number): number | null {
  if (count === 0) return null
  switch (key) {
    case 'ArrowDown':
      return Math.min(current + 1, count - 1)
    case 'ArrowUp':
      return Math.max(current - 1, 0)
    case 'Home':
      return 0
    case 'End':
      return count - 1
    default:
      return null
  }
}

/** The one list item that is in the Tab order (roving tabindex): the selected one, else the first. */
export function tabbableIndex(dirs: string[], selected: string | null): number {
  if (dirs.length === 0) return -1
  const i = selected === null ? -1 : dirs.indexOf(selected)
  return i === -1 ? 0 : i
}

/** Where Tab must jump to keep focus inside the dialog, or null to let the browser move it. current -1 = focus is outside. */
export function nextTrapIndex(count: number, current: number, shift: boolean): number | null {
  if (count === 0) return null
  if (current === -1) return shift ? count - 1 : 0
  if (!shift && current === count - 1) return 0
  if (shift && current === 0) return count - 1
  return null
}

export type FocusKind = 'input' | 'button' | 'option' | 'other'

/** Dialog-wide keys: Esc cancels the new-folder input first and only then closes; Enter uses the folder from non-interactive focus. */
export function dialogKeyAction(key: string, creating: boolean, kind: FocusKind): PickerAction | 'close' | null {
  if (key === 'Escape') return creating ? { type: 'newCancel' } : 'close'
  if (key === 'Enter' && kind === 'other') return { type: 'use' }
  return null
}
