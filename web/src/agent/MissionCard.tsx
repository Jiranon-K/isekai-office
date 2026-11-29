import type { MissionSummary } from '@shared/types'
import { useId } from 'react'
import { Button } from '@/components/ui/button'
import { MissionActions, ToolSummary } from './MissionActions'
import { promptBlocks } from './mission-logic'
import { MissionPrompt } from './MissionPrompt'

type MissionCardProps = {
  mission: MissionSummary
  collapsed: boolean
  onToggle(): void
  onJump(entryKey: string): void
}

const KEEP_CHAT_VISIBLE = { minHeight: '2rem', maxHeight: 'min(50%, calc(100% - 10rem))' }

function LatestAction({ mission }: { mission: MissionSummary }): React.JSX.Element {
  const [latest] = mission.actions
  if (!latest) {
    return <span className="min-w-0 flex-1 truncate text-caption text-muted-foreground">ยังไม่มีการใช้ tool</span>
  }
  return (
    <span className="flex min-w-0 flex-1 items-center gap-1.5">
      <ToolSummary action={latest} />
    </span>
  )
}

export function MissionCard({ mission, collapsed, onToggle, onJump }: MissionCardProps): React.JSX.Element {
  const titleId = useId()
  const bodyId = useId()
  return (
    <section aria-labelledby={titleId} style={KEEP_CHAT_VISIBLE} className="flex shrink-0 flex-col overflow-hidden border-b bg-card">
      <div className="flex h-8 shrink-0 items-center gap-2 px-3">
        <h3 id={titleId} className="text-small font-medium whitespace-nowrap text-foreground">
          สรุปภารกิจ
        </h3>
        {collapsed ? <LatestAction mission={mission} /> : <span className="flex-1" />}
        <Button
          variant="ghost"
          size="xs"
          aria-expanded={!collapsed}
          aria-controls={bodyId}
          aria-label={collapsed ? 'ขยายสรุปภารกิจ' : 'ย่อสรุปภารกิจ'}
          onClick={onToggle}
        >
          {collapsed ? 'ขยาย' : 'ย่อ'}
        </Button>
      </div>
      <div id={bodyId} hidden={collapsed} className="flex min-h-0 flex-col gap-2 overflow-y-auto px-3 pb-2">
        {promptBlocks(mission.prompts).map((block) => (
          <MissionPrompt key={block.label} {...block} />
        ))}
        <MissionActions actions={mission.actions} onJump={onJump} />
      </div>
    </section>
  )
}
