import { describe, expect, test } from 'bun:test'
import type { MissionSummary, SessionDetail } from '@shared/types'
import { actionTime, jumpLabel, missionOf, promptBlocks, targetLabel, toolLabel } from './mission-logic'
import { dayLabel, formatTime } from './panel-logic'

const MISSION: MissionSummary = { prompts: null, actions: [] }
const ENTRY = { role: 'user', text: 'hello', tools: [], at: null }

function session(overrides: Partial<SessionDetail> = {}): SessionDetail {
  return { id: 'a1', entries: [ENTRY], screen: null, mission: MISSION, ...overrides }
}

describe('missionOf', () => {
  test('shows the summary of the selected character', () => {
    expect(missionOf(session(), 'a1')).toBe(MISSION)
  })

  test.each([
    { name: 'nothing loaded', detail: null },
    { name: 'another character still loaded', detail: session({ id: 'a2' }) },
    { name: 'no messages', detail: session({ entries: [] }) },
    { name: 'a source without a summary', detail: session({ mission: undefined }) },
    { name: 'a null summary', detail: session({ mission: null }) }
  ])('hides the card with $name', ({ detail }) => {
    expect(missionOf(detail, 'a1')).toBeNull()
  })
})

describe('promptBlocks', () => {
  test('labels the first and the latest prompt', () => {
    expect(promptBlocks({ first: 'one', latest: 'two' })).toEqual([
      { label: 'คำสั่งแรก', text: 'one' },
      { label: 'คำสั่งล่าสุด', text: 'two' }
    ])
  })

  test('shows one block for a single prompt', () => {
    expect(promptBlocks({ first: 'one', latest: null })).toEqual([{ label: 'คำสั่ง', text: 'one' }])
  })

  test('shows none without a user prompt', () => {
    expect(promptBlocks(null)).toEqual([])
  })
})

describe('mission labels', () => {
  const row = { id: '1', at: null, entryKey: 'k' }

  test('keeps the last two segments of a file path', () => {
    expect(targetLabel('Edit', 'web/src/onboarding/Checklist.tsx')).toBe('onboarding/Checklist.tsx')
    expect(targetLabel('Read', 'C:\\repo\\web\\flags.ts')).toBe('web/flags.ts')
    expect(targetLabel('Write', 'README.md')).toBe('README.md')
  })

  test('keeps the first line of a command and the whole pattern', () => {
    expect(targetLabel('Bash', 'bun test web/src\nbun run typecheck')).toBe('bun test web/src')
    expect(targetLabel('Grep', 'web/src/a/b')).toBe('web/src/a/b')
  })

  test('has no target label without a target', () => {
    expect(targetLabel('TodoWrite', null)).toBeNull()
  })

  test('shortens an MCP tool to its action', () => {
    expect(toolLabel('mcp__postgres__explain_query')).toBe('explain_query')
    expect(toolLabel('Bash')).toBe('Bash')
  })

  test('names a row by tool and target, with or without a target', () => {
    expect(jumpLabel({ ...row, tool: 'Edit', target: 'web/src/a.ts' })).toBe('ไปที่ Edit src/a.ts ในแชท')
    expect(jumpLabel({ ...row, tool: 'TodoWrite', target: null })).toBe('ไปที่ TodoWrite ในแชท')
  })
})

describe('actionTime', () => {
  const now = new Date(2026, 10, 29, 12, 0).getTime()

  test('shows the clock time for today', () => {
    const at = new Date(2026, 10, 29, 9, 5).getTime()
    expect(actionTime(at, now)).toBe(formatTime(at))
  })

  test('shows the day for an earlier date', () => {
    const at = new Date(2026, 10, 28, 9, 5).getTime()
    expect(actionTime(at, now)).toBe(dayLabel(at))
  })

  test('shows nothing without a time', () => {
    expect(actionTime(null, now)).toBeNull()
  })
})
