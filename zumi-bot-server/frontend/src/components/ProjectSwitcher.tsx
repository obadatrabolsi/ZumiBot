import { useCallback, useRef, useState } from 'react'
import type { Project } from '@zumibot/shared/projects'
import { markOf, switcherMark, workLine, type WorkCount } from '../state/projectView'
import { useDismiss } from '../useDismiss'
import { MenuIcon } from './MenuIcon'

interface Props {
  project: Project | null
  projects: Project[]
  /** projectWork: per project id. */
  work: Record<string, WorkCount>
  /** Every chat's work, for the All chats row. */
  total: WorkCount
  /** Work outside the chosen project: the closed switcher shows it, so nothing is missed while filtered. */
  elsewhere: WorkCount
  onChoose(id: string | null): void
  onNew(): void
  onEdit(): void
}

/** One mark per row, as the sidebar's own rows: the approval badge, else a spinner with its count, else the unread dot. */
function WorkMarkView({ w }: { w: WorkCount }) {
  const mark = markOf(w)
  if (mark === 'waiting')
    return <span className="approval-badge compact" role="status" aria-label="Approval needed" data-testid="project-option-waiting" />
  if (mark === 'running')
    return (
      <span className="project-running" role="status" aria-label={`${w.running} running`} data-testid="project-option-running">
        <span className="spinner" />
        {w.running}
      </span>
    )
  if (mark === 'unread') return <span className="unread-dot" role="status" aria-label="Unread chats" data-testid="project-option-unread" />
  return null
}

/** The sidebar's project choice: All chats or one project, with what runs or waits in the others. */
export function ProjectSwitcher(p: Props) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const close = useCallback(() => setOpen(false), [])
  useDismiss(open, close, ref)
  const mark = switcherMark(p.elsewhere)

  const option = (id: string | null, name: string, w: WorkCount) => {
    const line = workLine(w)
    const on = (p.project?.id ?? null) === id
    return (
      <button
        key={id ?? ''}
        type="button"
        role="menuitemradio"
        aria-checked={on}
        className="project-option"
        data-testid="project-option"
        data-project-id={id ?? ''}
        onClick={() => {
          setOpen(false)
          p.onChoose(id)
        }}
      >
        <span className="project-option-text">
          <span className="project-option-name">{name}</span>
          {line !== '' && <span className="project-option-line">{line}</span>}
        </span>
        <WorkMarkView w={w} />
        {on && <MenuIcon name="check" className="menu-icon menu-current" />}
      </button>
    )
  }

  return (
    <div className="project-switcher" ref={ref} onMouseDown={(e) => e.stopPropagation()}>
      <button
        type="button"
        className={open ? 'project-switcher-button open' : 'project-switcher-button'}
        data-testid="project-switcher"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <MenuIcon name={p.project ? 'folderOpen' : 'inbox'} />
        <span className="project-switcher-name">{p.project?.name ?? 'All chats'}</span>
        {mark && (
          <span className="project-switcher-mark" role="status" data-testid="project-switcher-mark" data-kind={mark.kind}>
            {mark.kind === 'waiting' ? <span className="approval-badge compact" /> : <span className="spinner" />}
            {mark.label}
          </span>
        )}
        <svg
          className="project-switcher-chevron"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          aria-hidden="true"
        >
          <path d="M4 6l4 4 4-4" />
        </svg>
      </button>
      {open && (
        <div className="menu project-menu" role="menu" data-testid="project-menu">
          {option(null, 'All chats', p.total)}
          {p.projects.map((q) => option(q.id, q.name, p.work[q.id] ?? { running: 0, waiting: 0, unread: 0 }))}
          <div className="menu-sep" role="separator" />
          <button
            type="button"
            role="menuitem"
            data-testid="project-new"
            onClick={() => {
              setOpen(false)
              p.onNew()
            }}
          >
            <MenuIcon name="folderPlus" />
            New project…
          </button>
          {p.projects.length > 0 && (
            <button
              type="button"
              role="menuitem"
              data-testid="project-edit"
              onClick={() => {
                setOpen(false)
                p.onEdit()
              }}
            >
              <MenuIcon name="pencil" />
              Edit projects…
            </button>
          )}
        </div>
      )}
    </div>
  )
}
