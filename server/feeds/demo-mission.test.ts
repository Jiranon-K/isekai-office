import { describe, expect, test } from 'bun:test'
import type { MissionSummary, SessionDetail } from '@shared/types'
import { demoSession } from './demo'

const AGENT_IDS = ['a1', 'a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8']

async function missionOf(id: string): Promise<{ detail: SessionDetail; mission: MissionSummary }> {
  const detail = await demoSession(id, null)
  if (!detail.mission) {
    throw new Error(`demo session ${id} has no mission`)
  }
  return { detail, mission: detail.mission }
}

describe('demo mission summary', () => {
  test.each(AGENT_IDS)('every row of %s that can be clicked points at an entry that used that tool', async (id) => {
    const { detail, mission } = await missionOf(id)
    for (const action of mission.actions.filter((candidate) => candidate.entryKey !== null)) {
      expect(detail.entries.find((entry) => entry.key === action.entryKey)?.tools).toContain(action.tool)
    }
    expect(new Set(detail.entries.map((entry) => entry.key)).size).toBe(detail.entries.length)
    expect(new Set(mission.actions.map((action) => action.id)).size).toBe(mission.actions.length)
  })

  test('shows the first prompt, the latest prompt and the five newest actions, newest first', async () => {
    const { detail, mission } = await missionOf('a1')
    expect(detail.entries.flatMap((entry) => entry.tools).length).toBeGreaterThan(5)
    expect(mission.prompts?.first.startsWith('Add the onboarding checklist')).toBe(true)
    expect(mission.prompts?.latest).toBe('Looks good. Run the migration on the dev database.')
    expect(mission.actions.map((action) => action.target)).toEqual([
      'bun run db:migrate',
      'git status --short',
      'bun test web/src/onboarding\nbun run typecheck',
      'web/src/settings/SettingsPage.tsx',
      'web/src/onboarding/Checklist.tsx'
    ])
    const times = mission.actions.map((action) => action.at ?? 0)
    expect(times).toEqual([...times].sort((left, right) => right - left))
  })

  test('has a session with one prompt, an MCP tool and a tool without a target', async () => {
    const { detail, mission } = await missionOf('a3')
    expect(detail.entries.filter((entry) => entry.role === 'user')).toHaveLength(1)
    expect(mission.prompts?.latest).toBeNull()
    expect(mission.actions.some((action) => action.tool.startsWith('mcp__'))).toBe(true)
    expect(mission.actions.some((action) => action.target === null)).toBe(true)
  })

  test('has a session with no tool use', async () => {
    const { detail, mission } = await missionOf('a8')
    expect(detail.entries.flatMap((entry) => entry.tools)).toEqual([])
    expect(mission.actions).toEqual([])
    expect(mission.prompts?.latest).not.toBeNull()
  })

  test('has a session whose first prompt and oldest rows are older than the loaded history', async () => {
    const { detail, mission } = await missionOf('a2')
    expect(detail.entries.some((entry) => entry.text === mission.prompts?.first)).toBe(false)
    expect(mission.actions.map((action) => action.entryKey === null)).toEqual([false, false, false, true, true])
  })

  test('has a clickable row above the last forty entries', async () => {
    const { detail, mission } = await missionOf('a2')
    const lastForty = new Set(detail.entries.slice(-40).map((entry) => entry.key))
    expect(mission.actions.some((action) => action.entryKey !== null && !lastForty.has(action.entryKey))).toBe(true)
  })

  test('keeps entry keys and action ids across refreshes', async () => {
    const first = await missionOf('a2')
    await Bun.sleep(5)
    const second = await missionOf('a2')
    expect(second.detail.entries.map((entry) => entry.key)).toEqual(first.detail.entries.map((entry) => entry.key))
    expect(second.mission.actions.map((action) => action.id)).toEqual(first.mission.actions.map((action) => action.id))
  })
})
