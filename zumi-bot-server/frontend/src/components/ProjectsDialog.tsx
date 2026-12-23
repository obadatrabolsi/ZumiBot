import { useState } from 'react'
import { PROJECT_NAME_MAX, repoMainFolder, type Project, type ProjectInput } from '@zumibot/shared/projects'
import { addPlace, removePlace } from '../state/projectEdit'
import { api } from '../api'
import { Dialog } from './Dialog'

interface Props {
  projects: Project[]
  onSaved(p: Project): void
  onRemoved(list: Project[]): void
  onClose(): void
  onError(e: unknown): void
}

/** Edit projects…: rename, add or take away a project's places, remove a project. Its chats are never touched. */
export function ProjectsDialog(p: Props) {
  const [confirming, setConfirming] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const save = (input: ProjectInput): void => {
    setBusy(true)
    void api.projects
      .save(input)
      .then(p.onSaved, p.onError)
      .finally(() => setBusy(false))
  }

  const rename = (project: Project, value: string): void => {
    const name = value.trim().slice(0, PROJECT_NAME_MAX)
    // Empty restores the old name: a project always has one.
    if (name === '' || name === project.name) return
    save({ id: project.id, name, repos: project.repos, folders: project.folders })
  }

  const addFolder = async (project: Project): Promise<void> => {
    try {
      const path = await api.app.pickFolder(null)
      if (path === null) return
      save(addPlace(project, await api.projects.resolve(path)))
    } catch (e) {
      p.onError(e)
    }
  }

  const remove = (project: Project): void => {
    setBusy(true)
    void api.projects
      .remove(project.id)
      .then((list) => {
        setConfirming(null)
        p.onRemoved(list)
      }, p.onError)
      .finally(() => setBusy(false))
  }

  const places = (project: Project) => [
    ...project.repos.map((key) => ({ key, label: repoMainFolder(key) ?? key, repo: true })),
    ...project.folders.map((key) => ({ key, label: key, repo: false }))
  ]

  return (
    <Dialog title="Projects" testId="projects-dialog" onClose={p.onClose}>
      {p.projects.length === 0 && <p className="projects-empty">No projects yet.</p>}
      {p.projects.map((project) => (
        <section key={project.id} className="project-block" data-testid="project-block" aria-label={project.name}>
          <input
            key={project.name} // a saved or pushed name resets the field
            className="field project-name"
            data-testid="project-name"
            aria-label="Project name"
            defaultValue={project.name}
            maxLength={PROJECT_NAME_MAX}
            onBlur={(e) => {
              if (e.currentTarget.value.trim() === '') e.currentTarget.value = project.name
              rename(project, e.currentTarget.value)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.currentTarget.blur()
            }}
          />
          <ul className="project-places">
            {places(project).map((place) => (
              <li key={place.key} className="project-place" data-testid="project-place">
                <span className="project-place-path" data-tip={place.key}>
                  {place.label}
                </span>
                {place.repo && <span className="project-place-tag">git repo</span>}
                <button
                  type="button"
                  className="icon-btn"
                  data-testid="project-place-remove"
                  aria-label={`Remove ${place.label} from ${project.name}`}
                  disabled={busy}
                  onClick={() => save(removePlace(project, place.key))}
                >
                  ✕
                </button>
              </li>
            ))}
          </ul>
          <div className="project-actions">
            <button type="button" className="btn" data-testid="project-add-place" disabled={busy} onClick={() => void addFolder(project)}>
              Add folder…
            </button>
            <span className="grow" />
            {confirming === project.id ? (
              <span className="project-confirm">
                <span>Remove {project.name}? Its chats stay; only the filter goes.</span>
                <button type="button" className="btn" disabled={busy} onClick={() => setConfirming(null)}>
                  Cancel
                </button>
                <button
                  type="button"
                  className="btn danger"
                  data-testid="project-remove-confirm"
                  disabled={busy}
                  onClick={() => remove(project)}
                >
                  Remove
                </button>
              </span>
            ) : (
              <button type="button" className="btn danger" data-testid="project-remove" onClick={() => setConfirming(project.id)}>
                Remove project…
              </button>
            )}
          </div>
        </section>
      ))}
    </Dialog>
  )
}
