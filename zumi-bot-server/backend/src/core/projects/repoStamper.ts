import type { ChatMeta } from '@zumibot/shared/types'
import type { ChatStore } from '../store/chatStore'

/** Lookups at once: a backfill over thousands of chats must not start thousands of git processes. */
export const BACKFILL_CONCURRENCY = 4
/** Answers written to chats.json together: the index is rewritten whole, so one write per chat would hold the store. */
export const FLUSH_BATCH = 100
/** A part batch is written after this long, so a slow backfill still shows its chats in their projects. */
const FLUSH_MS = 1000

export interface RepoStamperDeps {
  list(): Promise<ChatMeta[]>
  patchManyInPlace: ChatStore['patchManyInPlace']
  repoOf(dir: string): Promise<string | null>
  push(meta: ChatMeta): void
  log?: (line: string) => void
  concurrency?: number
}

/**
 * Gives every chat its `repo` (projects.md): new chats as they are made by any path, older ones once at start. A chat's
 * folder never changes, so a stamped chat is never looked up again; a null answer leaves it for a later start.
 */
export class RepoStamper {
  private readonly queue: ChatMeta[] = []
  private readonly queued = new Set<string>()
  private readonly found = new Map<string, string>() // answers not written yet
  private workers = 0
  private stopped = false
  private idle: (() => void)[] = []
  private writing: Promise<void> = Promise.resolve()
  private timer: ReturnType<typeof setTimeout> | null = null

  constructor(private readonly d: RepoStamperDeps) {}

  /** The backfill: resolves once every chat without a repo has been looked up and written (or stop() ran). Never awaited at start. */
  async start(): Promise<void> {
    for (const meta of await this.d.list()) this.enqueue(meta, false)
    await this.drained()
  }

  /** A chat just made: it goes before the backfill's older chats, so it joins its project at once. */
  note(meta: ChatMeta): void {
    this.enqueue(meta, true)
  }

  /** Resolves once a write already under way has ended, so chats.json is not closed in the middle of it. */
  stop(): Promise<void> {
    this.stopped = true
    this.queue.length = 0
    this.queued.clear()
    this.found.clear()
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.settleIfIdle()
    return this.writing
  }

  private enqueue(meta: ChatMeta, first: boolean): void {
    if (this.stopped || meta.repo !== undefined || this.queued.has(meta.id)) return
    this.queued.add(meta.id)
    if (first) this.queue.unshift(meta)
    else this.queue.push(meta)
    this.pump()
  }

  private drained(): Promise<void> {
    if (this.workers === 0 && this.queue.length === 0 && this.found.size === 0) return this.writing
    return new Promise((r) => this.idle.push(r))
  }

  private settleIfIdle(): void {
    if (this.workers > 0 || this.queue.length > 0) return
    // Nothing left to look up: write what is held, then tell whoever waits.
    this.flush()
    void this.writing.then(() => {
      if (this.workers > 0 || this.queue.length > 0 || this.found.size > 0) return
      for (const r of this.idle.splice(0)) r()
    })
  }

  private pump(): void {
    const max = this.d.concurrency ?? BACKFILL_CONCURRENCY
    while (!this.stopped && this.workers < max && this.queue.length > 0) {
      const meta = this.queue.shift()!
      this.workers++
      void this.lookUp(meta).finally(() => {
        this.workers--
        this.queued.delete(meta.id)
        this.pump()
        this.settleIfIdle()
      })
    }
  }

  private async lookUp(meta: ChatMeta): Promise<void> {
    // A worktree that archive removed is gone from disk, but its source is the same repo.
    const dir = meta.worktree?.removed ? meta.worktree.source : meta.cwd
    let repo: string | null
    try {
      repo = await this.d.repoOf(dir)
    } catch (err) {
      ;(this.d.log ?? console.error)(`projects: reading the repo of chat ${meta.id} failed: ${err instanceof Error ? err.name : 'error'}`)
      return
    }
    if (repo === null || this.stopped) return
    this.found.set(meta.id, repo)
    if (this.found.size >= FLUSH_BATCH) this.flush()
    else this.timer ??= setTimeout(() => this.flush(), FLUSH_MS)
  }

  /** Writes the held answers in one store call; writes run one after another. */
  private flush(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    if (this.found.size === 0 || this.stopped) return
    const batch = new Map([...this.found].map(([id, repo]) => [id, (cur: ChatMeta) => (cur.repo === undefined ? { repo } : null)]))
    this.found.clear()
    this.writing = this.writing
      .then(() => this.d.patchManyInPlace(batch))
      .then(
        (saved) => {
          if (!this.stopped) for (const m of saved) this.d.push(m)
        },
        (err: unknown) =>
          (this.d.log ?? console.error)(`projects: writing ${batch.size} repos failed: ${err instanceof Error ? err.name : 'error'}`)
      )
  }
}
