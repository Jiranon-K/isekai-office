import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { parseTranscript, transcriptAt } from './history'

function userLine(uuid: string, content: string): string {
  return JSON.stringify({ type: 'user', uuid, message: { role: 'user', content } })
}

function textLine(uuid: string, text: string): string {
  return JSON.stringify({ type: 'assistant', uuid, message: { role: 'assistant', content: [{ type: 'text', text }] } })
}

function queuedLine(uuid: string, prompt: unknown, extra: Record<string, unknown> = {}): string {
  const attachment = { type: 'queued_command', commandMode: 'prompt', origin: { kind: 'human' }, source_uuid: `source-${uuid}`, prompt, ...extra }
  return JSON.stringify({ type: 'attachment', uuid, attachment })
}

describe('a prompt typed while the agent works', () => {
  test('is a user message in the chat and the latest prompt', () => {
    const lines = [userLine('u', 'FIRST'), textLine('a', 'on it'), queuedLine('q', 'TYPED WHILE BUSY')]
    const { entries, mission } = parseTranscript(lines.join('\n'))
    expect(entries.map((entry) => [entry.key, entry.role, entry.text])).toEqual([
      ['u', 'user', 'FIRST'],
      ['a', 'assistant', 'on it'],
      ['q', 'user', 'TYPED WHILE BUSY']
    ])
    expect(mission.prompts).toEqual({ first: 'FIRST', latest: 'TYPED WHILE BUSY' })
  })

  test('keeps the text of a prompt sent with an image and drops injected blocks', () => {
    const blocks = [{ type: 'text', text: '<artifact-view-context id="1">page</artifact-view-context>\nlook at this' }, { type: 'image' }]
    expect(parseTranscript(queuedLine('q', blocks)).entries.map((entry) => entry.text)).toEqual(['look at this'])
  })

  test.each([
    ['a notification', { commandMode: 'task-notification', origin: { kind: 'task-notification' } }],
    ['a prompt without an origin', { origin: undefined }],
    ['a message from another agent', { origin: { kind: 'peer' } }]
  ])('does not read %s', (_case, extra) => {
    expect(parseTranscript(queuedLine('q', 'not typed', extra)).entries).toEqual([])
  })

  test.each([
    ['the id it names', [queuedLine('q', 'go'), textLine('a', 'ok'), userLine('source-q', 'go')]],
    ['a copy right after it', [queuedLine('q', 'go'), userLine('u', 'go')]],
    ['a copy right before it', [userLine('u', 'go'), queuedLine('q', 'go')]]
  ])('shows once when a user record has %s', (_case, lines) => {
    expect(parseTranscript(lines.join('\n')).entries.filter((entry) => entry.role === 'user')).toHaveLength(1)
  })

  test('shows the same words again when the agent worked in between', () => {
    const lines = [userLine('u', 'continue'), textLine('a', 'done one step'), queuedLine('q', 'continue')]
    expect(parseTranscript(lines.join('\n')).entries.filter((entry) => entry.role === 'user')).toHaveLength(2)
  })
})

describe('line breaks inside a prompt beyond the part of the file that is read', () => {
  let folder = ''

  beforeAll(async () => {
    folder = await mkdtemp(join(tmpdir(), 'isekai-queued-'))
  })

  afterAll(async () => {
    await rm(folder, { recursive: true, force: true })
  })

  test('does not split the first prompt at a unicode line or paragraph separator', async () => {
    const opening = `one two three ${'ก'.repeat(70_000)}`
    const replies = Array.from({ length: 100 }, (_, index) => textLine(`r${index}`, `reply ${index}`))
    const path = join(folder, 'separators.jsonl')
    await writeFile(path, `${[userLine('first', opening), ...replies, userLine('latest', 'last ask')].join('\n')}\n`)
    expect((await transcriptAt(path, 2000))?.mission.prompts).toEqual({ first: opening, latest: 'last ask' })
  })
})
