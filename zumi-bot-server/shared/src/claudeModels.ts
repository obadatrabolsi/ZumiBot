/**
 * Every Claude model a picker offers (chat, Agent Studio, a command, a workflow step), in one list so a new release is one
 * line here (and its price in pricing.ts). An alias runs the CLI's latest model of its family; a full id stays on that version.
 * Ids from the claude-api skill's model table, read 2026-12-24; Mythos models are left out (verified organizations only).
 */
export type ClaudeFamily = 'haiku' | 'sonnet' | 'opus' | 'fable'

/** The CLI's aliases, cheapest first. */
export const CLAUDE_ALIASES = ['haiku', 'sonnet', 'opus', 'fable'] as const
export type ClaudeAlias = (typeof CLAUDE_ALIASES)[number]

/** Pinned versions, newest first within each family, strongest family first. */
export const CLAUDE_VERSIONS = [
  'claude-fable-5-2',
  'claude-fable-5-1',
  'claude-fable-5',
  'claude-opus-5-6',
  'claude-opus-5-5',
  'claude-opus-5',
  'claude-opus-4-8',
  'claude-opus-4-7',
  'claude-opus-4-6',
  'claude-sonnet-5-6',
  'claude-sonnet-5-5',
  'claude-sonnet-5',
  'claude-sonnet-4-6',
  'claude-haiku-5-5',
  'claude-haiku-4-5'
] as const
export type ClaudeVersion = (typeof CLAUDE_VERSIONS)[number]

export const CLAUDE_MODELS = [...CLAUDE_ALIASES, ...CLAUDE_VERSIONS] as const
export type ClaudeModel = ClaudeAlias | ClaudeVersion

export const isClaudeAlias = (v: unknown): v is ClaudeAlias => typeof v === 'string' && (CLAUDE_ALIASES as readonly string[]).includes(v)
export const isClaudeModel = (v: unknown): v is ClaudeModel => typeof v === 'string' && (CLAUDE_MODELS as readonly string[]).includes(v)

const FAMILY_LABEL: Record<ClaudeFamily, string> = { haiku: 'Haiku', sonnet: 'Sonnet', opus: 'Opus', fable: 'Fable' }
const VERSION = /^claude-(haiku|sonnet|opus|fable)-(\d+)(?:-(\d+))?$/

function parts(m: string): { family: ClaudeFamily; major: number; minor: number } | null {
  const v = VERSION.exec(m)
  return v ? { family: v[1] as ClaudeFamily, major: Number(v[2]), minor: v[3] === undefined ? 0 : Number(v[3]) } : null
}

/** 'opus' → 'Opus', 'claude-opus-5-6' → 'Opus 5.6'; any other name as written. */
export function claudeModelLabel(m: string): string {
  if (isClaudeAlias(m)) return FAMILY_LABEL[m]
  const p = parts(m)
  return p ? `${FAMILY_LABEL[p.family]} ${p.major}${p.minor ? `.${p.minor}` : ''}` : m
}

/**
 * How strong a model is, for "only a stronger one switches up" (chatModel.ts#turnModel): family first, then version. An
 * alias is its family's latest, so above every pinned version of it. -1 for a name not in the list.
 */
export function claudeModelRank(m: string | null | undefined): number {
  if (!isClaudeModel(m)) return -1
  if (isClaudeAlias(m)) return CLAUDE_ALIASES.indexOf(m) * 1000 + 999
  const p = parts(m)!
  return CLAUDE_ALIASES.indexOf(p.family) * 1000 + p.major * 10 + p.minor
}

/** One plain line per alias under its name in a menu: what picking it trades. */
export const ALIAS_LINE: Record<ClaudeAlias, string> = {
  fable: 'The most capable, for the hardest work; costs the most',
  opus: 'Very capable, slower, uses more of your plan',
  sonnet: 'Strong and quicker, a good everyday pick',
  haiku: 'Fastest and lightest, for simple tasks'
}

/** A menu's Claude options: the aliases strongest first, then every pinned version. */
export const CLAUDE_MENU: readonly ClaudeModel[] = [...[...CLAUDE_ALIASES].reverse(), ...CLAUDE_VERSIONS]
