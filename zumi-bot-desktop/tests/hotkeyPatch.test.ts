import { describe, expect, it } from 'vitest'
import { applyHotkeys, planHotkeys, type HotkeyPair } from '../src/main/hotkeyPatch'

const before: HotkeyPair = { voiceHotkey: 'Ctrl+Alt+Space', showHotkey: 'Ctrl+Shift+nummult' }

describe('planHotkeys', () => {
  it('leaves both alone when the patch names neither', () => {
    expect(planHotkeys({ startAtLogin: true }, before)).toEqual(before)
  })
  it('changes one and keeps the other', () => {
    expect(planHotkeys({ showHotkey: 'alt+ctrl+k' }, before)).toEqual({ voiceHotkey: 'Ctrl+Alt+Space', showHotkey: 'Ctrl+Alt+K' })
    expect(planHotkeys({ voiceHotkey: 'Ctrl+Shift+V' }, before)).toEqual({ voiceHotkey: 'Ctrl+Shift+V', showHotkey: 'Ctrl+Shift+nummult' })
  })
  it('turns one off with null', () => {
    expect(planHotkeys({ showHotkey: null }, before)).toEqual({ voiceHotkey: 'Ctrl+Alt+Space', showHotkey: null })
  })
  it('accepts the numpad key in any case', () => {
    expect(planHotkeys({ showHotkey: 'ctrl+shift+NUMMULT' }, { ...before, showHotkey: null }).showHotkey).toBe('Ctrl+Shift+nummult')
  })
  it('refuses a shortcut outside the grammar', () => {
    expect(() => planHotkeys({ showHotkey: 'Space' }, before)).toThrow('Invalid shortcut.')
    expect(() => planHotkeys({ voiceHotkey: 'Ctrl+Enter' }, before)).toThrow('Invalid shortcut.')
    expect(() => planHotkeys({ showHotkey: 5 }, before)).toThrow('Invalid shortcut.')
  })
  it('refuses the same accelerator for both, in any spelling', () => {
    const msg = 'The two shortcuts must be different.'
    expect(() => planHotkeys({ showHotkey: 'Ctrl+Alt+Space' }, before)).toThrow(msg)
    expect(() => planHotkeys({ voiceHotkey: 'shift+ctrl+NUMMULT' }, before)).toThrow(msg)
    expect(() => planHotkeys({ voiceHotkey: 'Ctrl+K', showHotkey: 'ctrl+k' }, before)).toThrow(msg)
  })
  it('lets both be off, and lets a swap through one at a time only', () => {
    expect(planHotkeys({ voiceHotkey: null, showHotkey: null }, before)).toEqual({ voiceHotkey: null, showHotkey: null })
    expect(planHotkeys({ voiceHotkey: 'Ctrl+Shift+nummult', showHotkey: 'Ctrl+Alt+Space' }, before)).toEqual({
      voiceHotkey: 'Ctrl+Shift+nummult',
      showHotkey: 'Ctrl+Alt+Space'
    })
  })
})

const regs = (failOn: string[] = []) => {
  const calls: string[] = []
  const mk = (name: string) => ({
    set: (acc: string | null) => {
      calls.push(`${name}:${acc}`)
      return { ok: acc === null || !failOn.includes(`${name}:${acc}`) }
    }
  })
  return { calls, voice: mk('voice'), show: mk('show') }
}

describe('applyHotkeys', () => {
  it('registers only what changed', () => {
    const r = regs()
    expect(applyHotkeys(r, before, { ...before, showHotkey: 'Ctrl+K' })).toBe(true)
    expect(r.calls).toEqual(['show:Ctrl+K'])
  })
  it('does nothing when nothing changed', () => {
    const r = regs()
    expect(applyHotkeys(r, before, before)).toBe(true)
    expect(r.calls).toEqual([])
  })
  it('puts both back when one is taken', () => {
    const r = regs(['show:Ctrl+K'])
    expect(applyHotkeys(r, before, { voiceHotkey: 'Ctrl+Shift+V', showHotkey: 'Ctrl+K' })).toBe(false)
    expect(r.calls).toEqual(['voice:null', 'show:null', 'voice:Ctrl+Shift+V', 'show:Ctrl+K', 'voice:Ctrl+Alt+Space', 'show:Ctrl+Shift+nummult'])
  })
  it('swaps the two without one finding the other still holding its key', () => {
    const held = new Map<string, string>() // accelerator -> slot
    const mk = (name: string) => {
      let own: string | null = null
      return {
        set: (acc: string | null) => {
          if (own !== null) held.delete(own)
          own = null
          if (acc !== null) {
            if (held.has(acc)) return { ok: false }
            held.set(acc, name)
            own = acc
          }
          return { ok: true }
        }
      }
    }
    const r = { voice: mk('voice'), show: mk('show') }
    r.voice.set(before.voiceHotkey)
    r.show.set(before.showHotkey)
    const swapped = { voiceHotkey: before.showHotkey, showHotkey: before.voiceHotkey }
    expect(applyHotkeys(r, before, swapped)).toBe(true)
    expect(held.get('Ctrl+Shift+nummult')).toBe('voice')
    expect(held.get('Ctrl+Alt+Space')).toBe('show')
  })
  it('turning off cannot fail', () => {
    const r = regs()
    expect(applyHotkeys(r, before, { ...before, voiceHotkey: null })).toBe(true)
  })
})
