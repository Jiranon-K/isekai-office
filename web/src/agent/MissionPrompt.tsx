import { useEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import type { PromptBlock } from './mission-logic'

function useIsClamped(text: string, open: boolean): [React.RefObject<HTMLParagraphElement | null>, boolean] {
  const ref = useRef<HTMLParagraphElement>(null)
  const [clamped, setClamped] = useState(false)

  useEffect(() => {
    const paragraph = ref.current
    if (!paragraph || open) {
      return
    }
    const measure = (): void => {
      if (paragraph.clientHeight > 0) {
        setClamped(paragraph.scrollHeight > paragraph.clientHeight + 1)
      }
    }
    const observer = new ResizeObserver(measure)
    observer.observe(paragraph)
    return () => observer.disconnect()
  }, [text, open])

  return [ref, clamped]
}

export function MissionPrompt({ label, text }: PromptBlock): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const [ref, clamped] = useIsClamped(text, open)
  return (
    <div className="flex flex-col items-start gap-1">
      <p className="text-caption text-muted-foreground">{label}</p>
      <p ref={ref} className={cn('w-full text-small text-foreground wrap-anywhere whitespace-pre-wrap', !open && 'line-clamp-2')}>
        {text}
      </p>
      {clamped ? (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
          className="focus-ring rounded-sm text-caption text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          {open ? 'ย่อข้อความ' : 'อ่านทั้งหมด'}
        </button>
      ) : null}
    </div>
  )
}
