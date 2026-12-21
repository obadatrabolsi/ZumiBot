import { accessSync, constants, statSync } from 'node:fs'
import { createLocalHost } from './localHost'

/** The shell would not start this server (no account folder, a profile in WSL): said on its error page as it is. */
export class LocalRefusal extends Error {}

export const missingFolderError = (label: string, dir: string): string => `The Claude account folder for ${label} is missing: ${dir}`

/**
 * A profile's account folder must be a folder this user can read: gone, a file or unreadable (an unplugged drive) is
 * refused. Only looked at, never made: the CLI would make an empty one and run signed out.
 */
export function readableFolder(
  dir: string,
  fs: { statSync(p: string): { isDirectory(): boolean }; accessSync(p: string, mode: number): void } = { statSync, accessSync }
): boolean {
  try {
    if (!fs.statSync(dir).isDirectory()) return false
    fs.accessSync(dir, constants.R_OK)
    return true
  } catch {
    return false
  }
}

export const PROFILE_IN_WSL = 'Profiles are not available when the local server runs in WSL.'

/** One `createLocalHost` per server on this computer, by entry id: each launches, stops and is forgotten on its own. */
export function createLocalHosts<T extends { stop(): Promise<void> }>(start: (id: string) => Promise<T>) {
  const hosts = new Map<string, ReturnType<typeof createLocalHost<T>>>()
  const of = (id: string): ReturnType<typeof createLocalHost<T>> => {
    let h = hosts.get(id)
    if (!h) {
      h = createLocalHost(() => start(id))
      hosts.set(id, h)
    }
    return h
  }
  const stop = async (id: string): Promise<void> => {
    const h = hosts.get(id)
    if (!h) return
    await h.stop()
    // Kept while something started it again meanwhile: dropping it would lose that server.
    if (!h.current() && !h.launching() && hosts.get(id) === h) hosts.delete(id)
  }
  return {
    ensure: (id: string): Promise<T> => of(id).ensure(),
    current: (id: string): T | null => hosts.get(id)?.current() ?? null,
    launching: (id: string): boolean => hosts.get(id)?.launching() ?? false,
    /** A server that died on its own. */
    forget(id: string, s: T): void {
      hosts.get(id)?.forget(s)
    },
    /** Also cancels a launch still in flight, whose server is stopped once it comes up. */
    stop,
    async stopAll(): Promise<void> {
      await Promise.all([...hosts.keys()].map(stop))
    },
    running: (): { id: string; server: T }[] =>
      [...hosts].flatMap(([id, h]) => {
        const server = h.current()
        return server ? [{ id, server }] : []
      }),
    /** Every id with a server or a launch in flight. */
    active: (): string[] => [...hosts].filter(([, h]) => h.current() !== null || h.launching()).map(([id]) => id)
  }
}
