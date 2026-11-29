import type { MissionAction, MissionPrompts, MissionSummary, SessionEntry } from '@shared/types'

const MINUTE = 60_000
const ACTION_LIMIT = 5
const RERUN_COUNT = 45

type Call = [tool: string, target: string | null]

type Turn = { role: 'user' | 'assistant'; minutesAgo: number; text: string; calls?: Call[] }

type Script = { older: Turn[]; loaded: Turn[] }

type KeyedTurn = Turn & { key: string; isLoaded: boolean }

export type DemoChat = { entries: SessionEntry[]; mission: MissionSummary }

function user(minutesAgo: number, text: string): Turn {
  return { role: 'user', minutesAgo, text }
}

function says(minutesAgo: number, text: string): Turn {
  return { role: 'assistant', minutesAgo, text }
}

function uses(minutesAgo: number, calls: Call[], text = ''): Turn {
  return { role: 'assistant', minutesAgo, text, calls }
}

const ONBOARDING: Script = {
  older: [],
  loaded: [
    user(42, 'Add the onboarding checklist from the spec. Keep it behind the new-team flag, store the progress per team, and do not change the settings page layout beyond one new section.'),
    says(42, 'I will read the spec and the settings page first, then add the checklist component.'),
    uses(40, [
      ['Read', 'docs/specs/onboarding-checklist.md'],
      ['Read', 'web/src/settings/SettingsPage.tsx'],
      ['Grep', 'newTeamFlag'],
      ['Read', 'web/src/flags.ts']
    ]),
    says(31, 'The checklist needs one new table for progress. I wrote the migration and the component with tests.'),
    uses(24, [
      ['Write', 'db/migrations/0042_onboarding_progress.sql'],
      ['Write', 'web/src/onboarding/Checklist.tsx'],
      ['Edit', 'web/src/settings/SettingsPage.tsx'],
      ['Bash', 'bun test web/src/onboarding\nbun run typecheck'],
      ['Bash', 'git status --short']
    ]),
    user(3, 'Looks good. Run the migration on the dev database.'),
    uses(2, [['Bash', 'bun run db:migrate']], 'Running the migration now.')
  ]
}

const SINGLE_PROMPT: Script = {
  older: [],
  loaded: [
    user(18, 'หน้ารายการคำสั่งซื้อโหลดช้าราวสี่วินาที ช่วยหาว่า query ไหนช้า แล้วเสนอวิธีแก้โดยยังไม่ต้องแก้ schema'),
    uses(16, [['Bash', 'bun run scripts/profile-orders.ts']], 'I will profile the orders page first.'),
    uses(9, [
      ['mcp__postgres__explain_query', 'select * from orders where team_id = $1 order by created_at desc'],
      ['TodoWrite', null]
    ]),
    says(4, 'The query scans the whole table. An index on team_id and created_at would cover it.')
  ]
}

const NO_TOOLS: Script = {
  older: [],
  loaded: [
    user(37, 'Draft the API changelog for 2.4.0 from the notes I pasted.'),
    says(36, 'Here is a first draft, grouped into Added, Changed and Fixed.'),
    user(31, 'Make it shorter.'),
    says(30, 'Changelog drafted for 2.4.0.')
  ]
}

function reruns(): Turn[] {
  return Array.from({ length: RERUN_COUNT }, (_, index) => says(60 - index, `Run ${index + 1} of ${RERUN_COUNT} passed.`))
}

const LONG_RUN: Script = {
  older: [
    user(190, 'The checkout test fails about one run in five. Find the cause, do not just add a retry.'),
    uses(188, [
      ['Read', 'web/src/checkout/checkout.test.ts'],
      ['Grep', 'waitForPayment']
    ])
  ],
  loaded: [
    uses(65, [['Edit', 'web/src/checkout/payment.ts']], 'The test reads the total before the payment call settles. I will await it.'),
    ...reruns(),
    user(6, 'Good. Now check that the other checkout tests do not have the same race.'),
    uses(5, [['Grep', 'waitForPayment\\(']]),
    uses(2, [['Read', 'web/src/checkout/refund.test.ts']])
  ]
}

const SCRIPTS: Record<string, Script> = { a2: LONG_RUN, a3: SINGLE_PROMPT, a8: NO_TOOLS }

function keyedTurns(agentId: string, { older, loaded }: Script): KeyedTurn[] {
  return [...older, ...loaded].map((turn, index) => ({ ...turn, key: `${agentId}-entry-${index}`, isLoaded: index >= older.length }))
}

function entryFrom(turn: KeyedTurn, now: number): SessionEntry {
  const tools = (turn.calls ?? []).map(([tool]) => tool)
  return { key: turn.key, role: turn.role, text: turn.text, tools, at: now - turn.minutesAgo * MINUTE }
}

function promptsOf(turns: KeyedTurn[]): MissionPrompts | null {
  const [first, ...later] = turns.filter((turn) => turn.role === 'user').map((turn) => turn.text)
  return first === undefined ? null : { first, latest: later.at(-1) ?? null }
}

function actionsOf(turn: KeyedTurn, now: number): MissionAction[] {
  return (turn.calls ?? []).map(([tool, target], index) => ({
    id: `${turn.key}-call-${index}`,
    tool,
    target,
    at: now - turn.minutesAgo * MINUTE,
    entryKey: turn.isLoaded ? turn.key : null
  }))
}

export function demoChat(agentId: string, now: number): DemoChat {
  const turns = keyedTurns(agentId, SCRIPTS[agentId] ?? ONBOARDING)
  return {
    entries: turns.filter((turn) => turn.isLoaded).map((turn) => entryFrom(turn, now)),
    mission: {
      prompts: promptsOf(turns),
      actions: turns.flatMap((turn) => actionsOf(turn, now)).slice(-ACTION_LIMIT).reverse()
    }
  }
}
