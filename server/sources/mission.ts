import type { MissionAction, MissionPrompts, MissionSummary, SessionEntry } from '@shared/types'

const ACTION_LIMIT = 5
const TARGET_LIMIT = 200
const PATH_FIELDS = ['file_path', 'notebook_path']
const TEXT_FIELDS = ['command', 'pattern', 'url', 'query', 'skill', 'description', 'path']
const INTERRUPT_PREFIX = '[Request interrupted'

export type ToolCall = { id: string | null; tool: string; target: string | null; at: number | null }

export type Turn = SessionEntry & { calls: ToolCall[]; queued?: { sourceKey: string | null } }

function fieldOf(input: Record<string, unknown>, fields: string[]): string | null {
  const found = fields.map((field) => input[field]).find((value) => typeof value === 'string' && value.trim() !== '')
  return typeof found === 'string' ? found.trim() : null
}

export function targetOf(input: unknown): string | null {
  if (typeof input !== 'object' || input === null) {
    return null
  }
  const record = input as Record<string, unknown>
  const path = fieldOf(record, PATH_FIELDS)
  if (path) {
    return path.length > TARGET_LIMIT ? `…${path.slice(1 - TARGET_LIMIT)}` : path
  }
  const text = fieldOf(record, TEXT_FIELDS)
  if (!text) {
    return null
  }
  return text.length > TARGET_LIMIT ? `${text.slice(0, TARGET_LIMIT - 1)}…` : text
}

export function isPrompt(turn: Turn): boolean {
  return turn.role === 'user' && !turn.text.startsWith(INTERRUPT_PREFIX)
}

function isSameTurn(left: Turn, right: Turn): boolean {
  return left === right || (left.key !== undefined && left.key === right.key)
}

function promptsOf(turns: Turn[], earlierPrompt: Turn | null): MissionPrompts | null {
  const prompts = turns.filter(isPrompt)
  const first = earlierPrompt ?? prompts[0]
  if (!first) {
    return null
  }
  const latest = prompts.at(-1)
  return { first: first.text, latest: latest && !isSameTurn(first, latest) ? latest.text : null }
}

function actionsOf(turn: Turn, isLoaded: boolean, turnIndex: number): MissionAction[] {
  return turn.calls.map((call, callIndex) => ({
    id: call.id ?? `${turn.key ?? turnIndex}-call-${callIndex}`,
    tool: call.tool,
    target: call.target,
    at: call.at,
    entryKey: isLoaded ? (turn.key ?? null) : null
  }))
}

export function missionFrom(turns: Turn[], loadedCount: number, earlierPrompt: Turn | null): MissionSummary {
  const firstLoaded = turns.length - loadedCount
  const actions = turns.flatMap((turn, index) => actionsOf(turn, index >= firstLoaded, index))
  return { prompts: promptsOf(turns, earlierPrompt), actions: actions.slice(-ACTION_LIMIT).reverse() }
}
