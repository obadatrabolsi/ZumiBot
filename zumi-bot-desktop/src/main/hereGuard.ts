import { mustAskToStop } from './desktopUpdateLogic'
import type { HereEntry } from './servers'

export interface Counts {
  busy: number
  processes: number
}

/** Every server on this computer, summed: the quit and update questions name them all. */
export const sumCounts = (per: readonly Counts[]): Counts =>
  per.reduce((a, c) => ({ busy: a.busy + c.busy, processes: a.processes + c.processes }), { busy: 0, processes: 0 })

/** The servers an app update stopped (or would have started), brought back if it ends without a restart. */
export interface UpdateHold {
  start: string[]
}

export const holdFor = (active: readonly string[]): UpdateHold => ({ start: [...new Set(active)] })

/** A view that wanted its server while the hold was on. */
export const holdAlso = (hold: UpdateHold, id: string): UpdateHold => (hold.start.includes(id) ? hold : { start: [...hold.start, id] })

/** The held ids still in the list and not running: one removed meanwhile stays gone. */
export function toRestart(hold: UpdateHold | null, running: readonly string[], listed: readonly string[]): string[] {
  if (!hold) return []
  return hold.start.filter((id) => listed.includes(id) && !running.includes(id))
}

/** A profile's builds folder is its own cache; the default's is the app's and stays. Null when not packaged. */
export const buildsToDelete = (entry: HereEntry, updatesDir: string | null): string | null => (entry.kind === 'profile' ? updatesDir : null)

/**
 * What the user agreed to stop for an app update. A page on this computer asked about its own server's replies only
 * (`page`); the shell's own question named the sum over every server (`shell`, 0 when nothing ran or nothing was asked).
 */
export type UpdateConsent = { kind: 'page'; id: string; n: number } | { kind: 'shell'; n: number }

/**
 * Whether stopping every server on this computer needs the shell's own question now. A page's yes covers its own
 * server's replies up to the count it asked about, never another server's, even when the total is no higher.
 */
export function mustAskForUpdate(consent: UpdateConsent, per: readonly { id: string; busy: number }[]): boolean {
  if (consent.kind === 'shell') return mustAskToStop({ busy: per.reduce((a, c) => a + c.busy, 0), consented: consent.n })
  const own = per.filter((c) => c.id === consent.id).reduce((a, c) => a + c.busy, 0)
  const others = per.filter((c) => c.id !== consent.id).reduce((a, c) => a + c.busy, 0)
  return others > 0 || own > consent.n
}

/** Sync is the default server's: off only when profiles are listed without it. A VPS-only list keeps it. */
export const syncAllowed = (kinds: readonly string[]): boolean => kinds.includes('local') || !kinds.includes('profile')
