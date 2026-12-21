/** The old name, one for every Local server. A cookie ignores the port, so a second local server's cookie would shadow the first's. */
export const LOCAL_COOKIE = 'cb_local'

export const localCookieName = (port: number): string => `${LOCAL_COOKIE}_${port}`

/** The names a Local server reads, own port first. The old name stays for a shell that has not been updated. */
export function localCookieNames(origin: string): string[] {
  let port = ''
  try {
    port = origin ? new URL(origin).port : ''
  } catch {
    /* no usable origin: only the old name */
  }
  return port ? [localCookieName(Number(port)), LOCAL_COOKIE] : [LOCAL_COOKIE]
}
