import { cleanHotkey } from '@zumibot/shared/island'

export interface HotkeyPair {
  voiceHotkey: string | null
  showHotkey: string | null
}

const FIELDS = ['voiceHotkey', 'showHotkey'] as const

/**
 * The two shortcuts after a settings patch: a field left out keeps its saved value, null turns it off, and a string must be a
 * valid accelerator whatever the page says. The two may not end up on the same one (the second registration would fail and
 * look like another app held it).
 */
export function planHotkeys(p: Record<string, unknown>, before: HotkeyPair): HotkeyPair {
  const next: HotkeyPair = { ...before }
  for (const f of FIELDS) {
    const v = p[f]
    if (v === undefined) continue
    if (v === null) {
      next[f] = null
      continue
    }
    const clean = cleanHotkey(v)
    if (clean === null) throw new Error('Invalid shortcut.')
    next[f] = clean
  }
  if (next.voiceHotkey !== null && next.voiceHotkey === next.showHotkey) throw new Error('The two shortcuts must be different.')
  return next
}

interface Slot {
  set(acc: string | null): { ok: boolean }
}

/** Registers what changed; if one cannot be (another app holds it) both go back to `before`, and false comes back. */
export function applyHotkeys(r: { voice: Slot; show: Slot }, before: HotkeyPair, next: HotkeyPair): boolean {
  // Both moving at once (a swap): let go of both first, or the first to register finds the other still holding its new key.
  if (next.voiceHotkey !== before.voiceHotkey && next.showHotkey !== before.showHotkey) {
    r.voice.set(null)
    r.show.set(null)
  }
  const ok =
    (next.voiceHotkey === before.voiceHotkey || r.voice.set(next.voiceHotkey).ok) &&
    (next.showHotkey === before.showHotkey || r.show.set(next.showHotkey).ok)
  if (ok) return true
  r.voice.set(before.voiceHotkey)
  r.show.set(before.showHotkey)
  return false
}
