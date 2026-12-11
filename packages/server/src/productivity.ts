import type { CardConfig, Config, Productivity } from './config.ts'
import type { DB } from './db.ts'
import type { EventRecord } from './events.ts'
import type { DailyState, DailyStrip } from './rules.ts'
import { mainWakes, SLEEP_CARD, STALE_HOURS, WAKE_CARD } from './sleep.ts'
import { valueKey } from './values.ts'

export const PRODUCTIVITY_CARD = 'productivity'
/** Days the card's strip shows, today included. */
export const STRIP_DAYS = 6

export const defaultProductivity: Productivity = { dayCut: 'midnight', denom: 50, green: 50, purple: 100, bar: false }

/** `key` names the day for its denominator: `d:` and the local date, or `w:` and the id of the wake that starts it. */
export interface DayWindow {
  key: string
  start: number
  /** Null while the day has not ended. */
  end: number | null
}

export interface ProductivityEntry {
  id: number
  cells: number
  /** The tags picked besides the card's own. */
  tags: string[]
}

export interface ProductivityDay extends DayWindow {
  denom: number
  used: number
  entries: ProductivityEntry[]
}

export interface ProductivityFace {
  percent: number
  used: number
  denom: number
  entries: ProductivityEntry[]
  green: number
  purple: number
  bar: boolean
}

export const settingsOf = (card: Pick<CardConfig, 'productivity'>): Productivity => card.productivity ?? defaultProductivity

const pad = (n: number) => String(n).padStart(2, '0')

function midnightWindow(at: number): DayWindow {
  const d = new Date(at * 1000)
  return {
    key: `d:${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
    start: new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() / 1000,
    end: new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime() / 1000,
  }
}

/**
 * The day `at` falls in and up to `count - 1` days before it, oldest first. A day from waking runs until the next wake
 * that ends a main sleep; before the first such wake, or when the last one is too old to still be awake, days fall back to midnight.
 */
export function dayWindows(dayCut: Productivity['dayCut'], events: EventRecord[], at: number, count: number): DayWindow[] {
  if (dayCut === 'wake') {
    const wakes = mainWakes(events.filter((e) => e.cardId === SLEEP_CARD || e.cardId === WAKE_CARD))
    const last = wakes.findLastIndex((w) => w.eventAt <= at)
    const stale = last >= 0 && at - wakes[last]!.eventAt > STALE_HOURS.awake * 3600
    if (last >= 0 && !stale) {
      return wakes.slice(Math.max(0, last - count + 1), last + 1).map((w, i, shown) => ({
        key: `w:${w.id}`,
        start: w.eventAt,
        end: (shown[i + 1] ?? wakes[last + 1])?.eventAt ?? null,
      }))
    }
  }
  const today = midnightWindow(at)
  return Array.from({ length: count }, (_, i) => midnightWindow(today.start - (count - 1 - i) * 86400 + 43200))
}

/** The unit the card's own tag carries its cells in. */
export function cellsKey(config: Pick<Config, 'tagGroups'>, card: Pick<CardConfig, 'root'>): string | null {
  const unit = config.tagGroups[card.root]?.values?.[card.root]?.unit
  return unit === undefined ? null : valueKey(card.root, unit)
}

export function denominators(db: DB, cardId: string): Map<string, number> {
  const rows = db.prepare<[string], { day_key: string; denom: number }>('SELECT day_key, denom FROM day_denominators WHERE card_id = ?').all(cardId)
  return new Map(rows.map((r) => [r.day_key, r.denom]))
}

/** A day back at the card's default forgets its own denominator. */
export function setDenominator(db: DB, card: CardConfig, key: string, denom: number) {
  if (denom === settingsOf(card).denom) db.prepare('DELETE FROM day_denominators WHERE card_id = ? AND day_key = ?').run(card.id, key)
  else {
    db.prepare(
      'INSERT INTO day_denominators (card_id, day_key, denom) VALUES (?, ?, ?) ON CONFLICT (card_id, day_key) DO UPDATE SET denom = excluded.denom',
    ).run(card.id, key, denom)
  }
}

export function forgetDenominators(db: DB, cardId: string) {
  db.prepare('DELETE FROM day_denominators WHERE card_id = ?').run(cardId)
}

/** The day's entries through this card; `except` leaves out the event being edited. */
export function buildDay(
  config: Pick<Config, 'tagGroups'>,
  card: CardConfig,
  events: EventRecord[],
  window: DayWindow,
  denoms: Map<string, number>,
  except?: number,
): ProductivityDay {
  const key = cellsKey(config, card)
  const entries = events
    .filter((e) => e.cardId === card.id && e.id !== except && e.eventAt >= window.start && (window.end === null || e.eventAt < window.end))
    .map((e) => {
      const cells = key === null ? 0 : e.facts[key]
      return { id: e.id, cells: typeof cells === 'number' ? cells : 0, tags: e.tags.filter((t) => t !== card.root) }
    })
    .filter((e) => e.cells > 0)
  return { ...window, denom: denoms.get(window.key) ?? settingsOf(card).denom, used: entries.reduce((n, e) => n + e.cells, 0), entries }
}

export const percentOf = (day: Pick<ProductivityDay, 'used' | 'denom'>) => Math.round((day.used / day.denom) * 100)

export function bandOf(percent: number, settings: Pick<Productivity, 'green' | 'purple'>): DailyState {
  if (percent <= 0) return 'none'
  if (percent > settings.purple) return 'purple'
  return percent >= settings.green ? 'good' : 'blue'
}

export function productivityFace(
  config: Pick<Config, 'tagGroups'>,
  card: CardConfig,
  events: EventRecord[],
  now: number,
  denoms: Map<string, number>,
): { face: ProductivityFace; strip: DailyStrip } {
  const settings = settingsOf(card)
  const days = dayWindows(settings.dayCut, events, now, STRIP_DAYS).map((w) => buildDay(config, card, events, w, denoms))
  const today = days.at(-1)!
  const percents = days.map(percentOf)
  return {
    face: { percent: percentOf(today), used: today.used, denom: today.denom, entries: today.entries, green: settings.green, purple: settings.purple, bar: settings.bar },
    strip: { values: percents, shown: percents, states: percents.map((p) => bandOf(p, settings)) },
  }
}
