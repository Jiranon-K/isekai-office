const INJECTED_NAMES = [
  'openbot_[\\w-]+',
  'local-command-[\\w-]+',
  'command-name',
  'command-message',
  'command-args',
  'system-reminder',
  'task-notification',
  'launch-selected-element',
  'ci-monitor-event',
  'create-pr-command',
  'artifact-view-context'
]
const LEADING_TAG = new RegExp(`^\\s*<(${INJECTED_NAMES.join('|')})(?:\\s[^>]*)?>`)

type Block = { name: string; body: string }

type Split = { blocks: Block[]; rest: string }

function splitLeadingBlocks(text: string): Split {
  const blocks: Block[] = []
  let rest = text
  while (true) {
    const opening = LEADING_TAG.exec(rest)
    const name = opening?.[1]
    if (!opening || !name) {
      return { blocks, rest: rest.trim() }
    }
    const closing = `</${name}>`
    const end = rest.indexOf(closing, opening[0].length)
    if (end === -1) {
      return { blocks, rest: rest.trim() }
    }
    blocks.push({ name, body: rest.slice(opening[0].length, end).trim() })
    rest = rest.slice(end + closing.length)
  }
}

function bodyOf(blocks: Block[], name: string): string {
  return blocks.find((block) => block.name === name)?.body ?? ''
}

function typedCommand(blocks: Block[]): string {
  const first = blocks.find((block) => block.name.startsWith('command-'))
  if (first?.name !== 'command-message') {
    return ''
  }
  return [bodyOf(blocks, 'command-name'), bodyOf(blocks, 'command-args')].filter(Boolean).join(' ')
}

export function typedText(text: string): string {
  const { blocks, rest } = splitLeadingBlocks(text)
  return [typedCommand(blocks), rest].filter(Boolean).join('\n\n')
}
