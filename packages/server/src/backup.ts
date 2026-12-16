import { z } from 'zod'
import { dictionaryIds, writeTags } from './checkin.ts'
import type { DB } from './db.ts'
import { legacyValues } from './legacy.ts'

const factSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('text'), value: z.string() }),
  z.object({ type: z.literal('integer'), value: z.number().int() }),
  z.object({ type: z.literal('real'), value: z.number() }),
  z.object({ type: z.literal('boolean'), value: z.boolean() }),
])

export const recordSchema = z.object({
  id: z.number().int(),
  card_id: z.string(),
  created_at: z.iso.datetime({ offset: true }),
  event_at: z.iso.datetime({ offset: true }),
  time_offset: z.number().int(),
  note: z.string().nullable(),
  tags: z.array(z.string()),
  facts: z.record(z.string(), factSchema),
})

export const monthFileSchema = z.object({
  version: z.literal(3),
  month: z.string(),
  records: z.array(recordSchema),
})

export type BackupRecord = z.infer<typeof recordSchema>
export type MonthFile = z.infer<typeof monthFileSchema>
type Fact = z.infer<typeof factSchema>

/** A boolean the old app stored becomes the number it stood for; every other value keeps its own type. */
const valueOf = (fact: Fact): number | string => (fact.type === 'boolean' ? (fact.value ? 1 : 0) : fact.value)

/** Reloads the database from old-format records; `roots` gives the root tag of each card, as the definitions name it. */
export function importRecords(db: DB, records: BackupRecord[], roots: Map<string, string>): number {
  const insertEvent = db.prepare(
    'INSERT INTO events (id, card_id, created_at, time_offset, note, root_id) VALUES (?, ?, ?, ?, ?, ?)',
  )

  const run = db.transaction(() => {
    db.exec(`
      DELETE FROM checkin_attachments;
      DELETE FROM event_facts;
      DELETE FROM event_values;
      DELETE FROM event_tags;
      DELETE FROM events;
      DELETE FROM cards;
      DELETE FROM day_denominators;
      DELETE FROM settings;
      DELETE FROM unit_dict;
      DELETE FROM tags_dict;
    `)
    const ids = dictionaryIds(db)
    for (const r of records) {
      const createdAt = Date.parse(r.created_at) / 1000
      if (createdAt + r.time_offset !== Date.parse(r.event_at) / 1000) {
        throw new Error(`event ${r.id}: created_at + time_offset does not match event_at`)
      }
      const root = roots.get(r.card_id) ?? null
      const given = Object.fromEntries(Object.entries(r.facts).map(([k, fact]) => [k, valueOf(fact)]))
      const { tags, values, facts } = legacyValues(root, r.tags, given)
      insertEvent.run(r.id, r.card_id, createdAt, r.time_offset, r.note, root === null ? null : ids.tag(root))
      writeTags(db, r.id, tags, values, facts)
    }
    return records.length
  })

  return run()
}
