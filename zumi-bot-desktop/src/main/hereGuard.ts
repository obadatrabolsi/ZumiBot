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
 * The running replies the user already agreed to stop. A page on this computer asked its user about its own server's
 * only, so another server's replies still ask before they stop; the shell's own question named the sum.
 */
export const consentedBy = (asker: 'page' | 'shell', own: number | null, total: number): number => (asker === 'page' ? (own ?? 0) : total)
