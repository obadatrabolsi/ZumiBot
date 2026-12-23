import { PROJECT_ID_RE } from '@zumibot/shared/projects'

// The chosen project is this device's view, as the rail mode is: kept in localStorage, never on the server.
export const CHOSEN_PROJECT_KEY = 'zumibot.project'

/** null = All. Storage that throws (private mode, a blocked origin) reads as All. */
export function readChosenProject(s: Pick<Storage, 'getItem'>): string | null {
  try {
    const v = s.getItem(CHOSEN_PROJECT_KEY)
    return v !== null && PROJECT_ID_RE.test(v) ? v : null
  } catch {
    return null
  }
}

export function writeChosenProject(s: Pick<Storage, 'setItem' | 'removeItem'>, id: string | null): void {
  try {
    if (id === null) s.removeItem(CHOSEN_PROJECT_KEY)
    else s.setItem(CHOSEN_PROJECT_KEY, id)
  } catch {
    // The choice then lasts only for this page.
  }
}
