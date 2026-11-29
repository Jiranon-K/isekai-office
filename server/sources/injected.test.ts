import { describe, expect, test } from 'bun:test'
import { parseTranscript } from './history'
import { typedText } from './injected'

const MEMORIES = '<openbot_saved_memories>\nremember this\n</openbot_saved_memories>'
const TURN_STYLE = '<openbot_turn_style>\nwrite one line first\n</openbot_turn_style>'

function userLine(uuid: string, content: unknown): string {
  return JSON.stringify({ type: 'user', uuid, message: { role: 'user', content } })
}

function textBlocks(...texts: string[]): { type: string; text: string }[] {
  return texts.map((text) => ({ type: 'text', text }))
}

function command(name: string, args: string): string {
  return `<command-message>${name.slice(1)}</command-message>\n<command-name>${name}</command-name>\n<command-args>${args}</command-args>`
}

describe('what the person typed', () => {
  test.each([
    ['wrappers before the text', `${MEMORIES}\n\n${TURN_STYLE}\n\nfix the login page`, 'fix the login page'],
    ['an unknown openbot wrapper', '<openbot_new_thing>x</openbot_new_thing>\ngo', 'go'],
    ['a tag with attributes', '<artifact-view-context id="1">page</artifact-view-context>\nmake it blue', 'make it blue'],
    ['a selected element before the text', '<launch-selected-element>div</launch-selected-element>\nalign this', 'align this'],
    ['only injected content', `${MEMORIES}\n\n${TURN_STYLE}`, ''],
    ['an injected notice', '<ci-monitor-event>"failed"</ci-monitor-event>', ''],
    ['a slash command with arguments', command('/pack:grill', 'the plan for 51'), '/pack:grill the plan for 51'],
    ['a slash command without arguments', command('/to-spec', ''), '/to-spec'],
    ['a built-in command of the terminal', '<command-name>/compact</command-name>\n<command-message>compact</command-message>', '']
  ])('reads %s', (_case, text, expected) => {
    expect(typedText(text)).toBe(expected)
  })

  test.each([
    'why does <system-reminder>this</system-reminder> show up?',
    `look at this\n${TURN_STYLE}`,
    '<svg viewBox="0 0 1 1"></svg>\nuse this icon',
    '<system-reminder> is the tag I mean'
  ])('keeps a tag the person wrote: %s', (text) => {
    expect(typedText(text)).toBe(text)
  })
})

describe('prompts and chat from a transcript with injected content', () => {
  const lines = [
    userLine('notice', '<task-notification>done</task-notification>'),
    userLine('first', textBlocks(MEMORIES, TURN_STYLE, 'build the card')),
    userLine('latest', command('/pack:review', 'the branch')),
    userLine('style-only', textBlocks(TURN_STYLE))
  ]

  test('uses the typed text for the first and the latest prompt', () => {
    expect(parseTranscript(lines.join('\n')).mission.prompts).toEqual({ first: 'build the card', latest: '/pack:review the branch' })
  })

  test('shows the same text in the chat and drops injected-only messages', () => {
    const { entries } = parseTranscript(lines.join('\n'))
    expect(entries.map((entry) => entry.text)).toEqual(['build the card', '/pack:review the branch'])
  })

  test('keeps a known tag the person pasted at the start', () => {
    const pasted = '<pasted_content id="1">\n<system-reminder>copied</system-reminder>\n</pasted_content>\nwhat is this'
    const [entry] = parseTranscript(userLine('paste', pasted)).entries
    expect(entry?.text).toBe('<system-reminder>copied</system-reminder>\n\nwhat is this')
  })
})
