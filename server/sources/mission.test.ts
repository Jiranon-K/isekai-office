import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { appendFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { ManagedRunner } from '../managed/runner'
import { parseTranscript, transcriptAt } from './history'
import { createLocalSource } from './local'
import { targetOf } from './mission'
import { transcriptFolder } from './transcripts'

const AT = '2026-11-25T03:00:00.000Z'

function userLine(uuid: string, content: string): string {
  return JSON.stringify({ type: 'user', uuid, timestamp: AT, message: { role: 'user', content } })
}

function textLine(uuid: string, text: string): string {
  return JSON.stringify({ type: 'assistant', uuid, timestamp: AT, message: { role: 'assistant', content: [{ type: 'text', text }] } })
}

function toolLine(uuid: string, name: string, input: Record<string, unknown>): string {
  const content = [{ type: 'tool_use', id: `call-${uuid}`, name, input }]
  return JSON.stringify({ type: 'assistant', uuid, timestamp: AT, message: { role: 'assistant', content } })
}

function replies(count: number, prefix = 'reply'): string[] {
  return Array.from({ length: count }, (_, index) => textLine(`${prefix}-${index}`, `${prefix} ${index}`))
}

let folder = ''

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'isekai-mission-'))
})

afterAll(async () => {
  await rm(folder, { recursive: true, force: true })
})

async function transcriptFile(name: string, lines: string[]): Promise<string> {
  const path = join(folder, `${name}.jsonl`)
  await writeFile(path, `${lines.join('\n')}\n`)
  return path
}

describe('mission summary of a transcript', () => {
  test('keeps the real first prompt past 200 entries and marks older actions as not loaded', () => {
    const lines = [
      userLine('first', 'build the thing'),
      toolLine('old', 'Read', { file_path: '/repo/spec.md' }),
      ...replies(250),
      userLine('latest', 'now ship it'),
      toolLine('new', 'Bash', { command: 'bun test' })
    ]
    const { entries, mission } = parseTranscript(lines.join('\n'))
    expect(entries).toHaveLength(200)
    expect(entries.some((entry) => entry.key === 'first')).toBe(false)
    expect(mission.prompts).toEqual({ first: 'build the thing', latest: 'now ship it' })
    expect(mission.actions).toEqual([
      { id: 'call-new', tool: 'Bash', target: 'bun test', at: Date.parse(AT), entryKey: 'new' },
      { id: 'call-old', tool: 'Read', target: '/repo/spec.md', at: Date.parse(AT), entryKey: null }
    ])
  })

  test('keeps the real first prompt when it is before the part of the file that is read', async () => {
    const path = await transcriptFile('long', [userLine('first', 'the opening ask'), ...replies(100), userLine('latest', 'the last ask')])
    const transcript = await transcriptAt(path, 2000)
    expect(transcript?.entries.some((entry) => entry.key === 'first')).toBe(false)
    expect(transcript?.mission.prompts).toEqual({ first: 'the opening ask', latest: 'the last ask' })
  })

  test('does not repeat a single prompt that is before the part of the file that is read', async () => {
    const path = await transcriptFile('lonely', [userLine('first', 'only ask'), ...replies(100)])
    expect((await transcriptAt(path, 2000))?.mission.prompts).toEqual({ first: 'only ask', latest: null })
  })

  test('returns the five newest actions of a merged tool run, all pointing at the entry that holds them', () => {
    const run = Array.from({ length: 7 }, (_, index) => toolLine(`t${index}`, 'Bash', { command: `step ${index}` }))
    const { entries, mission } = parseTranscript([userLine('u', 'go'), ...run].join('\n'))
    expect(entries.map((entry) => entry.key)).toEqual(['u', 't0'])
    expect(mission.actions.map((action) => action.target)).toEqual(['step 6', 'step 5', 'step 4', 'step 3', 'step 2'])
    expect(new Set(mission.actions.map((action) => action.entryKey))).toEqual(new Set(['t0']))
  })

  test('keeps entry keys when the 200 entry window slides', async () => {
    const path = await transcriptFile('sliding', [userLine('u', 'go'), ...replies(220)])
    const before = (await transcriptAt(path))?.entries.map((entry) => entry.key) ?? []
    await appendFile(path, `${replies(10, 'more').join('\n')}\n`)
    const after = (await transcriptAt(path))?.entries.map((entry) => entry.key) ?? []
    expect(after.slice(0, 190)).toEqual(before.slice(10))
  })

  test('shows a record written twice only once', () => {
    const twice = [userLine('u', 'go'), textLine('a', 'done')]
    expect(parseTranscript([...twice, ...twice].join('\n')).entries.map((entry) => entry.key)).toEqual(['u', 'a'])
  })

  test('does not count an interruption as a prompt', () => {
    const lines = [userLine('u', 'go'), userLine('i', '[Request interrupted by user]')]
    expect(parseTranscript(lines.join('\n')).mission.prompts).toEqual({ first: 'go', latest: null })
  })

  test('has no prompts and no actions for an empty transcript', () => {
    expect(parseTranscript('').mission).toEqual({ prompts: null, actions: [] })
  })
})

describe('action target', () => {
  test('keeps the file name of a long path and the start of a long command', () => {
    const path = targetOf({ file_path: `/repo/${'deep/'.repeat(80)}Checklist.tsx` })
    expect(path).toHaveLength(200)
    expect(path?.endsWith('deep/Checklist.tsx')).toBe(true)
    const command = targetOf({ command: `bun test ${'x'.repeat(400)}`, description: 'run tests' })
    expect(command).toHaveLength(200)
    expect(command?.startsWith('bun test x')).toBe(true)
  })

  test.each([
    [{ pattern: 'waitForPayment', path: 'web/src' }, 'waitForPayment'],
    [{ todos: [] }, null],
    [undefined, null]
  ])('reads the target of %p', (input, expected) => {
    expect(targetOf(input)).toBe(expected)
  })
})

describe('managed session detail', () => {
  test('takes entries and the summary from its transcript and keeps its screen', async () => {
    const worktree = '/work/managed'
    await mkdir(transcriptFolder(worktree, folder), { recursive: true })
    await writeFile(join(transcriptFolder(worktree, folder), 'abc.jsonl'), userLine('u', 'check auth'))
    const detail = { id: 'managed-abc', entries: [], screen: 'Do you want to proceed?' }
    const managed = {
      readSession: () => detail,
      listAgents: () => [{ id: 'managed-abc', worktree, session: 'abc' }]
    } as unknown as ManagedRunner
    const source = createLocalSource({ projectsDir: folder, recentMs: 1000, managed })
    const read = await source.readSession('managed-abc', null)
    expect(read.screen).toBe('Do you want to proceed?')
    expect(read.entries.map((entry) => entry.key)).toEqual(['u'])
    expect(read.mission?.prompts).toEqual({ first: 'check auth', latest: null })
  })
})
