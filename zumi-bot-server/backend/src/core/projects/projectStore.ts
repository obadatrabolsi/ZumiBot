import { promises as fs } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { join } from 'node:path'
import { PROJECTS_MAX, parseProjects, type Project, type ProjectInput } from '@zumibot/shared/projects'
import { writeFileAtomic } from '../fsutil'

/** projects.json: the project list. Its own file, so no older tab's sidebar save can wipe it. Never synced: paths are per machine. */
export class ProjectStore {
  private readonly file: string
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly dataDir: string,
    private readonly newId: () => string = randomUUID
  ) {
    this.file = join(dataDir, 'projects.json')
  }

  private run<T>(op: () => Promise<T>): Promise<T> {
    const next = this.queue.then(op, op)
    this.queue = next.catch(() => undefined)
    return next
  }

  private async read(): Promise<Project[]> {
    let text: string
    try {
      text = await fs.readFile(this.file, 'utf8')
    } catch {
      return []
    }
    let obj: unknown
    try {
      obj = JSON.parse(text)
    } catch {
      obj = null
    }
    if (typeof obj !== 'object' || obj === null || (obj as { v?: unknown }).v !== 1) {
      // Set aside, so the next save cannot destroy it unseen.
      await fs.rename(this.file, `${this.file}.corrupt-${Date.now()}`).catch(() => undefined)
      console.error(`projects: ${this.file} is not a projects file, moved aside`)
      return []
    }
    return parseProjects(obj)
  }

  private async write(projects: Project[]): Promise<void> {
    await fs.mkdir(this.dataDir, { recursive: true })
    await writeFileAtomic(this.file, JSON.stringify({ v: 1, projects }, null, 2), 0o600)
  }

  list(): Promise<Project[]> {
    return this.run(() => this.read())
  }

  /** `input` must already be parsed (parseProjectInput). No id: a new project at the end. */
  save(input: ProjectInput): Promise<Project> {
    return this.run(async () => {
      const list = await this.read()
      const { id, ...rest } = input
      if (id !== undefined) {
        if (!list.some((p) => p.id === id)) throw new Error('Project not found')
        const saved = { id, ...rest }
        await this.write(list.map((p) => (p.id === id ? saved : p)))
        return saved
      }
      if (list.length >= PROJECTS_MAX) throw new Error(`Too many projects (${PROJECTS_MAX} at most)`)
      const saved = { id: this.newId(), ...rest }
      await this.write([...list, saved])
      return saved
    })
  }

  remove(id: string): Promise<Project[]> {
    return this.run(async () => {
      const list = await this.read()
      const rest = list.filter((p) => p.id !== id)
      if (rest.length !== list.length) await this.write(rest)
      return rest
    })
  }
}
