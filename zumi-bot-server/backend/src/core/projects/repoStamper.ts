import type { ChatMeta } from '@zumibot/shared/types'
import type { ChatStore } from '../store/chatStore'

/** Lookups at once: a backfill over thousands of chats must not start thousands of git processes. */
export const BACKFILL_CONCURRENCY = 4

export interface RepoStamperDeps {
  list(): Promise<ChatMeta[]>
  patchInPlace: ChatStore['patchInPlace']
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
  private workers = 0
  private stopped = false
  private idle: (() => void)[] = []

  constructor(private readonly d: RepoStamperDeps) {}

  /** The backfill: resolves once every chat without a repo has been looked up (or stop() ran). Never awaited at start. */
  async start(): Promise<void> {
    for (const meta of await this.d.list()) this.note(meta)
    await this.drained()
  }

  note(meta: ChatMeta): void {
    if (this.stopped || meta.repo !== undefined || this.queued.has(meta.id)) return
    this.queued.add(meta.id)
    this.queue.push(meta)
    this.pump()
  }

  stop(): void {
    this.stopped = true
    this.queue.length = 0
    this.queued.clear()
    this.settleIfIdle()
  }

  private drained(): Promise<void> {
    if (this.workers === 0 && this.queue.length === 0) return Promise.resolve()
    return new Promise((r) => this.idle.push(r))
  }

  private settleIfIdle(): void {
    if (this.workers > 0 || this.queue.length > 0) return
    for (const r of this.idle.splice(0)) r()
  }

  private pump(): void {
    const max = this.d.concurrency ?? BACKFILL_CONCURRENCY
    while (!this.stopped && this.workers < max && this.queue.length > 0) {
      const meta = this.queue.shift()!
      this.workers++
      void this.stamp(meta).finally(() => {
        this.workers--
        this.queued.delete(meta.id)
        this.pump()
        this.settleIfIdle()
      })
    }
  }

  private async stamp(meta: ChatMeta): Promise<void> {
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
    const saved = await this.d.patchInPlace(meta.id, (cur) => (cur.repo === undefined ? { repo } : null))
    if (saved && !this.stopped) this.d.push(saved)
  }
}
