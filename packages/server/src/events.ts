import type { Attachment } from './attachments.ts'
import type { DB } from './db.ts'

/** A number a record carries: on one of its tags, or on the record itself when `tag` is null. */
export interface EventValue {
  tag: string | null
  value: number
  unit: string
}

export interface EventRecord {
  id: number
  cardId: string
  eventAt: number
  timeOffset: number
  note: string | null
  /** The card's own tag, on every record it makes; null for a quick note. */
  root: string | null
  /** The root first, then the tags someone picked, each once: what the rules filter on. */
  tags: string[]
  /** The record's own number first, then one for each tag that carries one. */
  values: EventValue[]
  /** How long it lasted in seconds, as a timer measured it; null for a record that was simply checked in. */
  duration: number | null
  /** The answers to the card's single-choice questions, by key. */
  facts: Record<string, string>
  attachments: Attachment[]
  versions: EventVersion[]
}

export interface EventVersion {
  id: number
  device: string
  editedAt: number
  shown: boolean
  deleted: boolean
  eventAt: number | null
  note: string | null
  tags: string[]
  values: EventValue[]
  facts: Record<string, string>
}

interface EventRow {
  id: number
  card_id: string
  event_at: number
  time_offset: number
  note: string | null
  root: string | null
  tags: string
  amounts: string
  duration: number | null
  facts: string
  attachments: string
  versions: string
}

/** The numbers a record carries in `unit`: its own first, then its tags' in tag order. */
export function valuesIn(event: Pick<EventRecord, 'values'>, unit: string): number[] {
  return event.values.flatMap((v) => (v.unit === unit ? [v.value] : []))
}

/** The root and the tags someone picked, each once. */
export function tagsOf(event: { root: string | null; tags: string[] }): string[] {
  return [...new Set([...(event.root === null ? [] : [event.root]), ...event.tags])]
}

const eventColumns = `
  SELECT e.id, e.card_id, e.event_at, e.time_offset, e.note,
    (SELECT t.name FROM tags_dict t WHERE t.id = e.root_id) AS root,
    (SELECT d.seconds FROM event_durations d WHERE d.event_id = e.id) AS duration,
    (SELECT json_group_array(name) FROM (
       SELECT t.name FROM event_tags et JOIN tags_dict t ON t.id = et.tag_id WHERE et.event_id = e.id ORDER BY et.position, et.id
    )) AS tags,
    (SELECT json_group_array(json_object('tag', tag, 'value', value, 'unit', unit)) FROM (
       SELECT (SELECT t.name FROM tags_dict t WHERE t.id = v.tag_id) AS tag, v.value AS value, u.name AS unit
       FROM event_values v JOIN unit_dict u ON u.id = v.unit_id
       WHERE v.event_id = e.id ORDER BY v.tag_id IS NOT NULL, v.id
    )) AS amounts,
    (SELECT json_group_object(key, value) FROM event_facts f WHERE f.event_id = e.id) AS facts,
    (SELECT json_group_array(json_object('id', id, 'name', name, 'type', type, 'size', size, 'thumb', json(iif(thumb, 'true', 'false')), 'width', width, 'height', height))
       FROM (SELECT * FROM checkin_attachments a WHERE a.checkin_id = e.id ORDER BY a.sort_order)) AS attachments,
    (SELECT json_group_array(json_object('id', id, 'device', device, 'editedAt', edited_at, 'shown', json(iif(shown, 'true', 'false')),
       'deleted', json(iif(deleted, 'true', 'false')), 'eventAt', event_at, 'note', note, 'tags', json(tags), 'values', json(amounts), 'facts', json(facts)))
       FROM (SELECT * FROM event_versions v WHERE v.event_id = e.id ORDER BY v.shown DESC, v.id)) AS versions
  FROM events e`

export function listEvents(db: DB, from: number, to: number): EventRecord[] {
  return db
    .prepare<[number, number], EventRow>(`${eventColumns} WHERE e.event_at >= ? AND e.event_at < ? ORDER BY e.event_at, e.id`)
    .all(from, to)
    .map(toRecord)
}

export function listConflicts(db: DB): EventRecord[] {
  return db
    .prepare<[], EventRow>(
      `${eventColumns} WHERE EXISTS (SELECT 1 FROM event_versions v WHERE v.event_id = e.id) ORDER BY e.event_at DESC, e.id DESC`,
    )
    .all()
    .map(toRecord)
}

/** Where a page of results stopped: the last event shown, so the next page starts just older than it. */
export interface SearchCursor {
  eventAt: number
  id: number
}

export interface SearchPage {
  events: EventRecord[]
  /** Every match, counted on the first page only. */
  total: number | null
  next: SearchCursor | null
}

const matches = `(e.note LIKE @pattern ESCAPE '\\'
  OR EXISTS (SELECT 1 FROM record_tags rt JOIN tags_dict t ON t.id = rt.tag_id WHERE rt.event_id = e.id AND t.name LIKE @pattern ESCAPE '\\'))`

/** Events whose note or any tag contains `text`, newest first, one page at a time. */
export function searchEvents(db: DB, text: string, limit: number, after: SearchCursor | null): SearchPage {
  const pattern = `%${text.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`
  const rows = db
    .prepare<{ pattern: string; at: number; id: number; take: number }, EventRow>(
      `${eventColumns}
       WHERE ${matches} AND (e.event_at < @at OR (e.event_at = @at AND e.id < @id))
       ORDER BY e.event_at DESC, e.id DESC LIMIT @take`,
    )
    .all({ pattern, at: after?.eventAt ?? Number.MAX_SAFE_INTEGER, id: after?.id ?? Number.MAX_SAFE_INTEGER, take: limit + 1 })
  const events = rows.slice(0, limit).map(toRecord)
  const last = events.at(-1)
  return {
    events,
    total: after ? null : db.prepare<{ pattern: string }, { n: number }>(`SELECT COUNT(*) AS n FROM events e WHERE ${matches}`).get({ pattern })!.n,
    next: rows.length > limit && last ? { eventAt: last.eventAt, id: last.id } : null,
  }
}

/** How many entries each local day holds, oldest day first; days without any are left out. */
export function dayCounts(db: DB): { date: string; count: number }[] {
  return db
    .prepare<[], { date: string; count: number }>(
      `SELECT date(event_at, 'unixepoch', 'localtime') AS date, COUNT(*) AS count FROM events GROUP BY 1 ORDER BY 1`,
    )
    .all()
}

/** A picture or video someone attached, with the event it sits on. */
export interface MediaItem extends Attachment {
  eventId: number
  eventAt: number
}

/** Every attached picture and video, newest event first and in each event's own order. */
export function listMedia(db: DB): MediaItem[] {
  return db
    .prepare<[], Omit<MediaItem, 'thumb'> & { thumb: number }>(
      `SELECT a.id, a.name, a.type, a.size, a.thumb, a.width, a.height, e.id AS eventId, e.event_at AS eventAt
       FROM checkin_attachments a JOIN events e ON e.id = a.checkin_id
       WHERE a.type LIKE 'image/%' OR a.type LIKE 'video/%'
       ORDER BY e.event_at DESC, e.id DESC, a.sort_order`,
    )
    .all()
    .map((row) => ({ ...row, thumb: row.thumb === 1 }))
}

function toRecord(row: EventRow): EventRecord {
  const picked = JSON.parse(row.tags) as string[]
  return {
    id: row.id,
    cardId: row.card_id,
    eventAt: row.event_at,
    timeOffset: row.time_offset,
    note: row.note,
    root: row.root,
    tags: tagsOf({ root: row.root, tags: picked }),
    values: JSON.parse(row.amounts) as EventValue[],
    duration: row.duration,
    facts: JSON.parse(row.facts) as Record<string, string>,
    attachments: JSON.parse(row.attachments) as Attachment[],
    versions: JSON.parse(row.versions) as EventVersion[],
  }
}
