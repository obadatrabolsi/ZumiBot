import { sumCounts, type Counts } from './hereGuard'

export interface PolledServer {
  busy(): Promise<number>
  processes(): Promise<number>
  awake(): Promise<number>
}

interface Poll<S> {
  server: S
  timer: ReturnType<typeof setInterval>
  busy: number
  processes: number
}

export interface HerePollDeps<S> {
  /** The server running now for this id (`hosts.current`): a poll of an older one counts nothing. */
  current(id: string): S | null
  pollMs: number
  /** A fresh read for the close flow waits this long per server; on no answer the last count stands. */
  refreshMs: number
  /** What keep-awake should ask, or null when no server is left to ask. */
  watchAwake(query: (() => Promise<number>) | null): void
}

const NONE: Counts = { busy: 0, processes: 0 }

/** Busy, process and keep-awake polls for every server on this computer, one timer per running server. */
export function createHerePolls<S extends PolledServer>(d: HerePollDeps<S>) {
  const polls = new Map<string, Poll<S>>()

  // Any server that wants the machine awake holds it; an older server's rejection reads as no.
  const anyAwake = (): Promise<number> =>
    Promise.all([...polls.values()].map((p) => p.server.awake().catch(() => 0))).then((ns) => (ns.includes(1) ? 1 : 0))

  function stop(id: string): void {
    const p = polls.get(id)
    if (!p) return
    clearInterval(p.timer)
    polls.delete(id)
    d.watchAwake(polls.size === 0 ? null : anyAwake) // the server that left no longer holds the machine awake
  }

  function countsOf(id: string): Counts {
    const p = polls.get(id)
    return p && d.current(id) === p.server ? { busy: p.busy, processes: p.processes } : NONE
  }

  function refresh(id: string): Promise<void> | undefined {
    const s = d.current(id)
    const p = polls.get(id)
    if (!s || p?.server !== s) return undefined
    const timeout = new Promise<never>((_, reject) => setTimeout(() => reject(new Error('busy timeout')), d.refreshMs).unref())
    const procs = Promise.race([s.processes(), timeout]).then(
      (n) => void (p.processes = n),
      () => {}
    )
    return Promise.race([s.busy(), timeout])
      .then((n) => void (p.busy = n))
      .finally(() => procs)
  }

  return {
    start(id: string, server: S): void {
      stop(id)
      const p: Poll<S> = {
        server,
        busy: 0,
        processes: 0,
        timer: setInterval(() => {
          void server.busy().then(
            (n) => (p.busy = n),
            () => (p.busy = 0)
          )
          void server.processes().then(
            (n) => (p.processes = n),
            () => (p.processes = 0)
          )
        }, d.pollMs)
      }
      p.timer.unref()
      polls.set(id, p)
      d.watchAwake(anyAwake) // again now, so a server that just started counts at once
    },
    stop,
    /** A launch a stop cancelled may have set up its poll before it saw the stop. */
    dropStale(id: string): void {
      const p = polls.get(id)
      if (p && p.server !== d.current(id)) stop(id)
    },
    ids: (): string[] => [...polls.keys()],
    countsOf,
    totals: (): Counts => sumCounts([...polls.keys()].map(countsOf)),
    /** Rejects when that server's busy count did not come in time. Undefined when it is not running. */
    refresh,
    /** Every running server, each within its own timeout; settles when all have. Undefined when none runs. */
    refreshAll(): Promise<void> | undefined {
      const pending = [...polls.keys()].flatMap((id) => refresh(id) ?? [])
      return pending.length === 0 ? undefined : Promise.allSettled(pending).then(() => undefined)
    }
  }
}
