import type { CardConfig, Config } from './config.ts'
import type { EventRecord } from './events.ts'
import { PRODUCTIVITY_CARD, productivityFace, type ProductivityFace } from './productivity.ts'
import { evaluateDays, evaluateNow, type CardStatus, type DailyStrip, type NowResult } from './rules.ts'
import { evaluateSleep, SLEEP_CARD, WAKE_CARD, type SleepPair } from './sleep.ts'

export interface CardModel {
  id: string
  name: string
  emoji: string
  status: CardStatus
  mode: NowResult['mode']
  progress: number
  nowHours: number | null
  lastAt: number | null
  maxHours: number | null
  strip: DailyStrip | null
  /** Only the productivity card; its water is the day's fill instead of time since the last record. */
  productivity: ProductivityFace | null
}

export interface SleepCard extends SleepPair {
  sleepCard: { id: string; name: string; emoji: string }
  wakeCard: { id: string; name: string; emoji: string }
}

/** The home's TODO side: what is listed, in order, and what rests there unseen until its first threshold passes. */
export interface TodoList {
  listed: CardModel[]
  resting: CardModel[]
  /** Red, yellow, and never recorded though it has thresholds: what the corner button counts. */
  due: number
}

export interface Dashboard {
  now: number
  sleep: SleepCard | null
  /** The productivity card has its own section, after sleep and before everything else. */
  productivity: CardModel | null
  urgent: CardModel[]
  others: CardModel[]
  todo: TodoList
}

const STATUS_PRIORITY: Record<CardStatus, number> = { danger: 1, warning: 2, pending: 3, good: 4, unknown: 5 }

function urgency(card: CardModel): number {
  if (card.nowHours == null || card.maxHours == null || card.maxHours <= 0) return -1
  const ratio = card.nowHours / card.maxHours
  return card.mode === 'soon' ? 1 / Math.max(ratio, 0.001) : ratio
}

const resting = (card: CardModel) => card.status === 'pending' || (card.mode === 'late' && card.status === 'good')

/** Red, yellow, never recorded, ready again after a spell too soon, and last whatever keeps no time. */
function todoRank(card: CardModel): number {
  if (card.mode === null) return 4
  if (card.status === 'danger') return 0
  if (card.status === 'warning') return 1
  return card.status === 'unknown' ? 2 : 3
}

export function todoList(cards: CardModel[]): TodoList {
  const listed = cards
    .filter((c) => !resting(c))
    .sort(
      (a, b) =>
        todoRank(a) - todoRank(b) ||
        (todoRank(a) === 4 ? (a.lastAt ?? -Infinity) - (b.lastAt ?? -Infinity) : urgency(b) - urgency(a)) ||
        a.name.localeCompare(b.name),
    )
  return { listed, resting: cards.filter(resting), due: listed.filter((c) => todoRank(c) <= 2).length }
}

export function cardModel(card: Pick<CardConfig, 'id' | 'name' | 'root' | 'emoji' | 'rules'>, events: EventRecord[], now: number): CardModel {
  const result = evaluateNow(card.rules, card.root, events, now)
  return {
    id: card.id,
    name: card.name,
    emoji: card.emoji,
    status: result.status,
    mode: result.mode,
    progress: result.progress,
    nowHours: result.mode !== null && result.lastAt !== null ? (now - result.lastAt) / 3600 : null,
    lastAt: result.lastAt,
    maxHours: result.maxHours,
    strip: evaluateDays(card.rules, card.root, events, now, 6),
    productivity: null,
  }
}

function productivityModel(config: Config, card: CardConfig, events: EventRecord[], now: number, denoms: Map<string, number>): CardModel {
  const { face, strip } = productivityFace(config, card, events, now, denoms)
  return {
    id: card.id,
    name: card.name,
    emoji: card.emoji,
    status: 'unknown',
    mode: null,
    progress: Math.min(face.percent, 100),
    nowHours: null,
    lastAt: null,
    maxHours: null,
    strip,
    productivity: face,
  }
}

/** `denoms`: the productivity card's days that hold other than its default. */
export function buildDashboard(config: Config, events: EventRecord[], now: number, denoms: Map<string, number> = new Map()): Dashboard {
  const sleepCard = config.cards.find((c) => c.id === SLEEP_CARD)
  const wakeCard = config.cards.find((c) => c.id === WAKE_CARD)
  const hasSleep = sleepCard !== undefined && wakeCard !== undefined

  const own = config.cards.find((c) => c.id === PRODUCTIVITY_CARD)
  const cards = config.cards.filter((c) => c.id !== PRODUCTIVITY_CARD && (!hasSleep || (c.id !== SLEEP_CARD && c.id !== WAKE_CARD)))
  const home = cards
    .filter((c) => c.side !== 'todo')
    .map((card) => cardModel(card, events, now))
    .sort(
      (a, b) =>
        STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status] || urgency(b) - urgency(a) || a.name.localeCompare(b.name),
    )

  return {
    now,
    sleep: hasSleep
      ? {
          ...evaluateSleep(events, now),
          sleepCard: { id: sleepCard.id, name: sleepCard.name, emoji: sleepCard.emoji },
          wakeCard: { id: wakeCard.id, name: wakeCard.name, emoji: wakeCard.emoji },
        }
      : null,
    productivity: own ? productivityModel(config, own, events, now, denoms) : null,
    urgent: home.filter((c) => c.status === 'danger' || c.status === 'warning'),
    others: home.filter((c) => c.status !== 'danger' && c.status !== 'warning'),
    todo: todoList(cards.filter((c) => c.side === 'todo').map((card) => cardModel(card, events, now))),
  }
}
