import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { MissionSummary, SessionEntry } from '@shared/types'
import { typedText } from './injected'
import { isPrompt, missionFrom, targetOf, type ToolCall, type Turn } from './mission'
import { readTail, transcriptFolder } from './transcripts'

const HISTORY_BYTES = 32 * 1024 * 1024
const HISTORY_LIMIT = 200
const CACHE_LIMIT = 8
const PASTE_TAG = /<\/?pasted_content[^>]*>/g

type Block = { type?: string; text?: string; name?: string; id?: string; input?: unknown }

export type Transcript = { entries: SessionEntry[]; mission: MissionSummary }

type CacheEntry = { key: string; transcript: Transcript }

const cache = new Map<string, CacheEntry>()

function parseLine(line: string): Record<string, any> | null {
  try {
    return JSON.parse(line)
  } catch {
    return null
  }
}

function blocksOf(content: unknown): Block[] {
  return Array.isArray(content) ? content.filter((block) => typeof block === 'object' && block !== null) : []
}

function withoutPasteTags(text: string): string {
  return text.replace(PASTE_TAG, '').trim()
}

function joinedText(content: unknown): string {
  return blocksOf(content)
    .filter((block) => block.type === 'text' && typeof block.text === 'string')
    .map((block) => (block.text ?? '').trim())
    .filter(Boolean)
    .join('\n\n')
}

function textOf(content: unknown): string {
  return typeof content === 'string' ? withoutPasteTags(content) : joinedText(content)
}

function userTextOf(content: unknown): string {
  return typeof content === 'string' ? withoutPasteTags(typedText(content)) : typedText(joinedText(content))
}

function callsOf(content: unknown, at: number | null): ToolCall[] {
  return blocksOf(content)
    .filter((block) => block.type === 'tool_use' && typeof block.name === 'string')
    .map((block) => ({ id: block.id ?? null, tool: block.name ?? '', target: targetOf(block.input), at }))
}

function isHidden(record: Record<string, any>): boolean {
  return Boolean(record.isMeta || record.isSidechain || record.isCompactSummary)
}

function timeOf(record: Record<string, any>): number | null {
  const at = Date.parse(record.timestamp)
  return Number.isNaN(at) ? null : at
}

function keyOf(record: Record<string, any>): { key?: string } {
  return typeof record.uuid === 'string' ? { key: record.uuid } : {}
}

function userTurn(record: Record<string, any>): Turn | null {
  const text = userTextOf(record.message?.content)
  if (text === '') {
    return null
  }
  return { ...keyOf(record), role: 'user', text, tools: [], at: timeOf(record), calls: [] }
}

function queuedTurn(record: Record<string, any>): Turn | null {
  const attachment = record.attachment
  if (attachment?.type !== 'queued_command' || attachment.commandMode !== 'prompt' || attachment.origin?.kind !== 'human') {
    return null
  }
  const turn = userTurn({ ...record, message: { content: attachment.prompt } })
  return turn && { ...turn, queued: { sourceKey: typeof attachment.source_uuid === 'string' ? attachment.source_uuid : null } }
}

function assistantTurn(record: Record<string, any>): Turn | null {
  const text = textOf(record.message?.content)
  const at = timeOf(record)
  const calls = callsOf(record.message?.content, at)
  if (text === '' && calls.length === 0) {
    return null
  }
  return { ...keyOf(record), role: 'assistant', text, tools: calls.map((call) => call.tool), at, calls }
}

function toTurn(line: string): Turn | null {
  if (!['"type":"user"', '"type":"assistant"', '"queued_command"'].some((marker) => line.includes(marker))) {
    return null
  }
  const record = parseLine(line)
  if (!record || isHidden(record)) {
    return null
  }
  if (record.type === 'user') {
    return userTurn(record)
  }
  if (record.type === 'attachment') {
    return queuedTurn(record)
  }
  return record.type === 'assistant' ? assistantTurn(record) : null
}

function isToolRun(entry: SessionEntry): boolean {
  return entry.role === 'assistant' && entry.text === ''
}

function joinTools<Entry extends SessionEntry>(previous: Entry, next: Entry): Entry {
  return { ...previous, tools: [...previous.tools, ...next.tools], at: next.at }
}

function joinTurns(previous: Turn, next: Turn): Turn {
  return { ...joinTools(previous, next), calls: [...previous.calls, ...next.calls] }
}

export function mergeToolRuns<Entry extends SessionEntry>(entries: Entry[], join: (previous: Entry, next: Entry) => Entry = joinTools): Entry[] {
  const merged: Entry[] = []
  for (const entry of entries) {
    const previous = merged.at(-1)
    if (previous && isToolRun(entry) && isToolRun(previous)) {
      merged[merged.length - 1] = join(previous, entry)
      continue
    }
    merged.push(entry)
  }
  return merged
}

function withoutRepeats(turns: Turn[]): Turn[] {
  const seen = new Set<string>()
  return turns.filter((turn) => {
    if (turn.key === undefined) {
      return true
    }
    if (seen.has(turn.key)) {
      return false
    }
    seen.add(turn.key)
    return true
  })
}

function isStoredCopy(neighbour: Turn | undefined, queued: Turn): boolean {
  return neighbour !== undefined && neighbour.role === 'user' && !neighbour.queued && neighbour.text === queued.text
}

function withoutQueuedCopies(turns: Turn[]): Turn[] {
  const keys = new Set(turns.map((turn) => turn.key))
  return turns.filter((turn, index) => {
    if (!turn.queued) {
      return true
    }
    if (turn.queued.sourceKey !== null && keys.has(turn.queued.sourceKey)) {
      return false
    }
    return !isStoredCopy(turns[index - 1], turn) && !isStoredCopy(turns[index + 1], turn)
  })
}

function entryOf({ calls: _calls, queued: _queued, ...entry }: Turn): SessionEntry {
  return entry
}

export function parseTranscript(text: string, limit = HISTORY_LIMIT, earlierPrompt: Turn | null = null): Transcript {
  const parsed = text
    .split('\n')
    .map(toTurn)
    .filter((turn) => turn !== null)
  const turns = mergeToolRuns(withoutQueuedCopies(withoutRepeats(parsed)), joinTurns)
  const loaded = turns.slice(-limit)
  return { entries: loaded.map(entryOf), mission: missionFrom(turns, loaded.length, earlierPrompt) }
}

async function* linesOf(path: string): AsyncGenerator<string> {
  let pending = ''
  for await (const chunk of createReadStream(path, { encoding: 'utf8' })) {
    const [continued = '', ...following] = String(chunk).split('\n')
    const lines = [pending + continued, ...following]
    pending = lines.pop() ?? ''
    yield* lines
  }
  if (pending !== '') {
    yield pending
  }
}

async function firstPromptBefore(path: string, end: number): Promise<Turn | null> {
  let offset = 0
  for await (const line of linesOf(path)) {
    if (offset > end) {
      return null
    }
    const turn = toTurn(line)
    if (turn && isPrompt(turn)) {
      return turn
    }
    offset += Buffer.byteLength(line) + 1
  }
  return null
}

async function readTranscript(path: string, size: number, tailBytes: number): Promise<Transcript> {
  const earlierPrompt = size > tailBytes ? await firstPromptBefore(path, size - tailBytes) : null
  return parseTranscript(await readTail(path, size, tailBytes), HISTORY_LIMIT, earlierPrompt)
}

function remember(path: string, entry: CacheEntry): void {
  cache.delete(path)
  cache.set(path, entry)
  const [oldest] = cache.keys()
  if (cache.size > CACHE_LIMIT && oldest !== undefined) {
    cache.delete(oldest)
  }
}

export async function transcriptAt(path: string, tailBytes = HISTORY_BYTES): Promise<Transcript | null> {
  const info = await stat(path).catch(() => null)
  if (!info) {
    return null
  }
  const key = `${info.mtimeMs}:${info.size}:${tailBytes}`
  const cached = cache.get(path)
  const transcript = cached?.key === key ? cached.transcript : await readTranscript(path, info.size, tailBytes)
  remember(path, { key, transcript })
  return transcript
}

export async function sessionTranscript(worktree: string, session: string, projectsDir?: string): Promise<Transcript | null> {
  return transcriptAt(join(transcriptFolder(worktree, projectsDir), `${session}.jsonl`))
}

export async function historyAt(path: string): Promise<SessionEntry[] | null> {
  return (await transcriptAt(path))?.entries ?? null
}
