import { describe, expect, it } from 'vitest'
import { CHOSEN_PROJECT_KEY, readChosenProject, writeChosenProject } from '../../src/state/projectChoice'

function memory() {
  const m = new Map<string, string>()
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k)
  }
}
const broken = {
  getItem: (): string | null => {
    throw new Error('denied')
  },
  setItem: (): void => {
    throw new Error('denied')
  },
  removeItem: (): void => {
    throw new Error('denied')
  }
}

describe('chosen project', () => {
  it('reads back what it wrote, under zumibot.project', () => {
    const s = memory()
    writeChosenProject(s, 'w')
    expect(s.m.get('zumibot.project')).toBe('w')
    expect(CHOSEN_PROJECT_KEY).toBe('zumibot.project')
    expect(readChosenProject(s)).toBe('w')
  })
  it('null (All) removes the key', () => {
    const s = memory()
    writeChosenProject(s, 'w')
    writeChosenProject(s, null)
    expect(s.m.has(CHOSEN_PROJECT_KEY)).toBe(false)
    expect(readChosenProject(s)).toBeNull()
  })
  it('a throwing storage reads null and writes nothing, without throwing', () => {
    expect(readChosenProject(broken)).toBeNull()
    expect(() => writeChosenProject(broken, 'w')).not.toThrow()
    expect(() => writeChosenProject(broken, null)).not.toThrow()
  })
  it('a stored value that is no project id reads null', () => {
    const s = memory()
    s.setItem(CHOSEN_PROJECT_KEY, 'not an id!')
    expect(readChosenProject(s)).toBeNull()
  })
})
