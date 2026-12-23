import { isAbsolute } from 'node:path'

/**
 * Whether a server's page may open the system folder dialog: only a server on this computer that runs natively, since
 * a hosted server's folders, and a WSL server's (`/home/...`), are not paths this computer's dialog can name.
 */
export const nativeFolderAllowed = (runsHere: boolean, inWsl: boolean): boolean => runsHere && !inWsl

/** Where the dialog opens: the page's folder when it is a plain absolute path, else home. */
export function dialogStart(start: unknown, home: string): string {
  return typeof start === 'string' && start.length <= 4096 && !start.includes('\0') && isAbsolute(start) ? start : home
}
