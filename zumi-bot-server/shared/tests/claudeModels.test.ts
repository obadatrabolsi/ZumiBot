import { describe, expect, it } from 'vitest'
import { CLAUDE_MENU, CLAUDE_VERSIONS, claudeModelLabel, claudeModelRank, isClaudeModel } from '@zumibot/shared/claudeModels'

describe('claudeModels', () => {
  it('labels aliases by family and versions with their number', () => {
    expect(claudeModelLabel('fable')).toBe('Fable')
    expect(claudeModelLabel('claude-opus-5-6')).toBe('Opus 5.6')
    expect(claudeModelLabel('claude-sonnet-5')).toBe('Sonnet 5')
    expect(claudeModelLabel('claude-haiku-4-5')).toBe('Haiku 4.5')
    expect(claudeModelLabel('gpt-6')).toBe('gpt-6')
  })

  it('offers the new releases, aliases first in the menu', () => {
    for (const m of ['fable', 'claude-fable-5-2', 'claude-opus-5-6', 'claude-sonnet-5-6']) expect(isClaudeModel(m)).toBe(true)
    expect(isClaudeModel('claude-mythos-5-2')).toBe(false)
    expect(CLAUDE_MENU.slice(0, 4)).toEqual(['fable', 'opus', 'sonnet', 'haiku'])
    expect(CLAUDE_MENU).toHaveLength(4 + CLAUDE_VERSIONS.length)
  })

  it('ranks by family, then version, with an alias above its pinned versions', () => {
    const order = [
      'claude-haiku-4-5',
      'claude-haiku-5-5',
      'haiku',
      'claude-sonnet-5-6',
      'sonnet',
      'claude-opus-4-6',
      'claude-opus-5',
      'claude-opus-5-6',
      'opus',
      'claude-fable-5-2',
      'fable'
    ]
    const ranks = order.map(claudeModelRank)
    expect([...ranks].sort((a, b) => a - b)).toEqual(ranks)
    expect(claudeModelRank('claude-opus-4-1')).toBe(-1)
  })
})
