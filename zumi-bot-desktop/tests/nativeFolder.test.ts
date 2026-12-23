import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { dialogStart, nativeFolderAllowed } from '../src/main/nativeFolder'

describe('nativeFolderAllowed', () => {
  it('only for a server on this computer that runs natively', () => {
    expect(nativeFolderAllowed(true, false)).toBe(true)
    expect(nativeFolderAllowed(false, false)).toBe(false) // hosted: its folders are not this computer's
    expect(nativeFolderAllowed(true, true)).toBe(false) // WSL: /home/... is no path the dialog can name
  })
})

describe('dialogStart', () => {
  const home = join('/', 'home', 'me')
  it('opens at the page folder when it is a plain absolute path, else home', () => {
    const abs = join(home, 'work')
    expect(dialogStart(abs, home)).toBe(abs)
    expect(dialogStart('relative/dir', home)).toBe(home)
    expect(dialogStart(42, home)).toBe(home)
    expect(dialogStart(`${abs}\0x`, home)).toBe(home)
    expect(dialogStart('/'.repeat(5000), home)).toBe(home)
  })
})
