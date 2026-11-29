import type { MissionAction } from '@shared/types'
import { useId } from 'react'
import { Badge } from '@/components/badge'
import { cn } from '@/lib/utils'
import { actionTime, jumpLabel, targetLabel, toolLabel } from './mission-logic'

type JumpHandler = (entryKey: string) => void

const ROW = 'flex h-6 w-full items-center gap-1.5 rounded-sm px-1 text-left'

export function ToolSummary({ action, muted }: { action: MissionAction; muted?: boolean }): React.JSX.Element {
  return (
    <>
      <Badge variant="outline" className="w-18 shrink-0 font-mono" title={action.tool}>
        <span className="truncate">{toolLabel(action.tool)}</span>
      </Badge>
      <span
        title={action.target ?? undefined}
        className={cn('min-w-0 flex-1 truncate font-mono text-caption', muted ? 'text-muted-foreground' : 'text-foreground')}
      >
        {targetLabel(action.tool, action.target)}
      </span>
    </>
  )
}

function ActionTime({ at }: { at: number | null }): React.JSX.Element | null {
  const label = actionTime(at, Date.now())
  return label ? <span className="text-caption text-muted-foreground tabular-nums">{label}</span> : null
}

function ActionRow({ action, onJump }: { action: MissionAction; onJump: JumpHandler }): React.JSX.Element {
  const { entryKey } = action
  if (entryKey === null) {
    return (
      <li className={ROW}>
        <ToolSummary action={action} muted />
        <Badge variant="muted">เก่า</Badge>
        <ActionTime at={action.at} />
      </li>
    )
  }
  return (
    <li>
      <button type="button" aria-label={jumpLabel(action)} onClick={() => onJump(entryKey)} className={cn(ROW, 'focus-ring hover:bg-muted')}>
        <ToolSummary action={action} />
        <ActionTime at={action.at} />
      </button>
    </li>
  )
}

export function MissionActions({ actions, onJump }: { actions: MissionAction[]; onJump: JumpHandler }): React.JSX.Element {
  const headingId = useId()
  return (
    <div className="flex flex-col gap-1">
      <p id={headingId} className="text-caption text-muted-foreground">
        ทำล่าสุด
      </p>
      {actions.length === 0 ? (
        <p className="text-small text-muted-foreground">ยังไม่มีการใช้ tool</p>
      ) : (
        <ul aria-labelledby={headingId} className="flex flex-col">
          {actions.map((action) => (
            <ActionRow key={action.id} action={action} onJump={onJump} />
          ))}
        </ul>
      )}
      {actions.some((action) => action.entryKey === null) ? (
        <p className="text-caption text-muted-foreground">รายการ “เก่า” ไม่อยู่ในประวัติแชทที่โหลดไว้ จึงกดข้ามไปไม่ได้</p>
      ) : null}
    </div>
  )
}
