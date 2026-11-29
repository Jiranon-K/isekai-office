import type { MissionAction, MissionPrompts, MissionSummary, SessionDetail } from '@shared/types'
import { dayLabel, formatTime } from './panel-logic'

export type PromptBlock = { label: string; text: string }

const PATH_TOOLS = new Set(['Edit', 'Write', 'Read'])
const PATH_SEGMENTS = 2

export function missionOf(session: SessionDetail | null, agentId: string): MissionSummary | null {
  if (!session || session.id !== agentId || session.entries.length === 0) {
    return null
  }
  return session.mission ?? null
}

export function promptBlocks(prompts: MissionPrompts | null): PromptBlock[] {
  if (!prompts) {
    return []
  }
  if (prompts.latest === null) {
    return [{ label: 'คำสั่ง', text: prompts.first }]
  }
  return [
    { label: 'คำสั่งแรก', text: prompts.first },
    { label: 'คำสั่งล่าสุด', text: prompts.latest }
  ]
}

export function toolLabel(tool: string): string {
  return tool.startsWith('mcp__') ? (tool.split('__').at(-1) ?? tool) : tool
}

export function targetLabel(tool: string, target: string | null): string | null {
  if (!target) {
    return null
  }
  if (PATH_TOOLS.has(tool)) {
    return target.split(/[\\/]/).filter(Boolean).slice(-PATH_SEGMENTS).join('/')
  }
  return target.split('\n')[0] ?? target
}

export function actionTime(at: number | null, now: number): string | null {
  const day = dayLabel(at)
  return day === dayLabel(now) ? formatTime(at) : day
}

export function jumpLabel({ tool, target }: MissionAction): string {
  return ['ไปที่', toolLabel(tool), targetLabel(tool, target), 'ในแชท'].filter(Boolean).join(' ')
}
