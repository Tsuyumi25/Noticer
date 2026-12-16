import type { CardConfig, Config, FactInput, TagUnit, Unit } from './config.ts'
import type { DB } from './db.ts'
import type { EventValue } from './events.ts'
import { rootTags } from './tags.ts'

export type ChoiceInput = FactInput & { key: string }

/**
 * A tag that carries a number, as the sheet offers it: its unit and how that unit is kept, what it starts at when
 * picked (the pinned default, else the number it last carried) and the amounts worth one tap (its usual ones, else
 * those of the other tags in its unit).
 */
export type ItemInput = Unit &
  Pick<TagUnit, 'pad'> & {
    tag: string
    unit: string
    default: number | null
    candidates: number[]
  }

export interface CardInputs {
  /** Every tag this card can pick that carries a number, the card's own tag first when it carries one. */
  items: ItemInput[]
  choices: ChoiceInput[]
}

const RECENT = 200

function byCount(values: number[]): number[] {
  const counts = new Map<number, number>()
  for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1)
  return [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([v]) => v)
}

const pushRecent = (map: Map<string, number[]>, key: string, value: number) => {
  const list = map.get(key) ?? []
  if (list.length < RECENT) list.push(value)
  map.set(key, list)
}

/** What the sheet of this card puts in: the tags it can pick that carry a number, and its questions. */
export function cardInputs(db: DB, config: Config, card: CardConfig): CardInputs {
  const listed = rootTags(db, config, card.root)
  // A card's own tag may also sit in one of its groups; it is offered once, as the record's own number.
  const offered = [...new Set([card.root, ...listed.groups.flatMap((g) => g.tags.map((t) => t.label)), ...listed.ungrouped])].filter((tag) => config.tagUnits[tag])
  const rows = db
    .prepare<[string], { tag: string | null; unit: string; value: number }>(
      `SELECT (SELECT t.name FROM tags_dict t WHERE t.id = v.tag_id) AS tag, u.name AS unit, v.value AS value
       FROM event_values v JOIN unit_dict u ON u.id = v.unit_id JOIN events e ON e.id = v.event_id JOIN tags_dict rt ON rt.id = e.root_id
       WHERE rt.name = ?
       ORDER BY e.event_at DESC, e.id DESC, v.id`,
    )
    .all(card.root)

  /** Each tag's numbers in its own unit, the card's own number under its tag, and every number by unit. */
  const byTag = new Map<string, number[]>()
  const byUnit = new Map<string, number[]>()
  for (const r of rows) {
    const tag = r.tag ?? card.root
    if (config.tagUnits[tag]?.unit !== r.unit) continue
    pushRecent(byTag, tag, r.value)
    pushRecent(byUnit, r.unit, r.value)
  }

  const items = offered.map((tag): ItemInput => {
    const { unit, default: pinned, pad } = config.tagUnits[tag]!
    const history = byTag.get(tag) ?? []
    return {
      ...config.units[unit]!,
      ...(pad ? { pad } : {}),
      tag,
      unit,
      default: pinned ?? history[0] ?? null,
      candidates: byCount(history.length ? history : (byUnit.get(unit) ?? [])).slice(0, 4),
    }
  })
  const choices = (card.facts ?? []).map((key) => ({ ...config.factInputs[key]!, key }))
  return { items, choices }
}

/** A number as it arrives: on one of the record's tags, or on the record itself when no tag is named. */
export interface ValueInput {
  tag?: string
  value: number
  unit: string
}

export type ValuesResult = { ok: true; values: EventValue[] } | { ok: false; status: 400; error: string }

/**
 * Reads a record's numbers: each on a tag the record carries, or on the record itself through the card's own tag, in the
 * unit that tag carries, at that unit's decimals, one per owner.
 */
export function readValues(config: Config, card: CardConfig, tags: string[], given: ValueInput[]): ValuesResult {
  const values: EventValue[] = []
  const taken = new Set<string | null>()
  for (const item of given) {
    const tag = item.tag === undefined || item.tag === card.root ? null : item.tag.trim()
    if (tag !== null && !tags.includes(tag)) return { ok: false, status: 400, error: `${tag} carries a number but this record does not carry it` }
    if (taken.has(tag)) return { ok: false, status: 400, error: tag === null ? 'a record takes one number of its own' : `${tag} takes one number` }
    taken.add(tag)
    const owner = tag ?? card.root
    const unit = config.tagUnits[owner]?.unit
    if (unit === undefined) return { ok: false, status: 400, error: `${owner} carries no number` }
    if (unit !== item.unit) return { ok: false, status: 400, error: `${owner} carries its number in ${unit}` }
    const { decimals } = config.units[unit]!
    if (item.value < 0 || Number(item.value.toFixed(decimals)) !== item.value) {
      return { ok: false, status: 400, error: `${unit} takes a non-negative number with at most ${decimals} decimals` }
    }
    values.push({ tag, value: item.value, unit })
  }
  // The record's own number reads first, as it does everywhere else.
  return { ok: true, values: [...values.filter((v) => v.tag === null), ...values.filter((v) => v.tag !== null)] }
}

export type ChoicesResult = { ok: true; facts: Record<string, string> } | { ok: false; status: 400 | 422; error: string }

/** Reads the answers to a card's choices: each key is one of them and each value one of its options. */
export function readChoices(config: Config, card: CardConfig, given: Record<string, string>): ChoicesResult {
  const choices = card.facts ?? []
  const facts: Record<string, string> = {}
  for (const k of Object.keys(given)) {
    if (!choices.includes(k)) return { ok: false, status: 400, error: `card ${card.id} asks nothing called ${k}` }
  }
  for (const k of choices) {
    const input = config.factInputs[k]!
    const value = given[k]
    if (value === undefined) {
      if (input.required) return { ok: false, status: 422, error: `${k} is required` }
      continue
    }
    if (!input.options.some((o) => o.value === value)) return { ok: false, status: 400, error: `${k} is not one of its options` }
    facts[k] = value
  }
  return { ok: true, facts }
}
