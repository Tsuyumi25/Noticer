import { attachmentIdsOf, setAttachments, type AttachmentFiles } from './attachments.ts'
import type { DB } from './db.ts'
import type { EventValue } from './events.ts'

/** The tags someone picked, trimmed, without blanks or repeats. */
export function pickedTags(picked: string[]): string[] {
  return [...new Set(picked.map((t) => t.trim()).filter((t) => t !== ''))]
}

export interface CheckinInput {
  note: string | null
  /** The card's own tag, which is in no record's picked tags; null for a quick note. */
  root: string | null
  /** The tags someone picked, in their order. */
  tags: string[]
  /** The numbers the record carries: its own, and one for each tag that takes one. */
  values: EventValue[]
  /** The answers to the card's single-choice questions. */
  facts: Record<string, string>
  /** How long it lasted in seconds; null when it was checked in without a timer. */
  duration: number | null
  timeOffset: number
  /** Attachment ids in display order; checked beforehand to be uploads this event may take. */
  attachments: string[]
}

export function dictionaryIds(db: DB) {
  const findTag = db.prepare<[string], { id: number }>('SELECT id FROM tags_dict WHERE name = ?')
  const insertTag = db.prepare('INSERT INTO tags_dict (name) VALUES (?)')
  const findUnit = db.prepare<[string], { id: number }>('SELECT id FROM unit_dict WHERE name = ?')
  const insertUnit = db.prepare('INSERT INTO unit_dict (name) VALUES (?)')
  return {
    tag: (name: string) => findTag.get(name)?.id ?? Number(insertTag.run(name).lastInsertRowid),
    unit: (name: string) => findUnit.get(name)?.id ?? Number(insertUnit.run(name).lastInsertRowid),
  }
}

/** Writes a record's tags in the order given, the numbers they carry, and the answers to its choices. */
export function writeTags(db: DB, id: number, tags: string[], values: EventValue[], facts: Record<string, string>) {
  const ids = dictionaryIds(db)
  const insertTag = db.prepare('INSERT INTO event_tags (event_id, position, tag_id) VALUES (?, ?, ?)')
  const insertValue = db.prepare('INSERT INTO event_values (event_id, tag_id, unit_id, value) VALUES (?, ?, ?, ?)')
  const insertFact = db.prepare('INSERT INTO event_facts (event_id, key, value) VALUES (?, ?, ?)')
  ;[...new Set(tags)].forEach((tag, position) => insertTag.run(id, position, ids.tag(tag)))
  for (const v of values) {
    insertValue.run(id, v.tag === null ? null : ids.tag(v.tag), ids.unit(v.unit), Number.isInteger(v.value) ? BigInt(v.value) : v.value)
  }
  for (const [key, value] of Object.entries(facts)) insertFact.run(id, key, value)
}

export function createCheckin(
  db: DB,
  files: AttachmentFiles,
  cardId: string,
  { note, root, tags, values, duration, facts, timeOffset, attachments, now }: CheckinInput & { now: number },
): number {
  const insertEvent = db.prepare('INSERT INTO events (card_id, created_at, time_offset, note, root_id) VALUES (?, ?, ?, ?, ?)')
  return db.transaction(() => {
    const rootId = root === null ? null : dictionaryIds(db).tag(root)
    const id = Number(insertEvent.run(cardId, now, timeOffset, note, rootId).lastInsertRowid)
    writeTags(db, id, tags, values, facts)
    writeDuration(db, id, duration)
    setAttachments(db, files, id, attachments)
    return id
  })()
}

export interface StoredEvent {
  cardId: string
  createdAt: number
  duration: number | null
}

export function findEvent(db: DB, id: number): StoredEvent | undefined {
  return db
    .prepare<[number], StoredEvent>(
      'SELECT card_id AS cardId, created_at AS createdAt, (SELECT seconds FROM event_durations WHERE event_id = events.id) AS duration FROM events WHERE id = ?',
    )
    .get(id)
}

function writeDuration(db: DB, id: number, seconds: number | null) {
  db.prepare('DELETE FROM event_durations WHERE event_id = ?').run(id)
  if (seconds !== null) db.prepare('INSERT INTO event_durations (event_id, seconds) VALUES (?, ?)').run(id, seconds)
}

/** Replaces an event's note, time, tags, numbers, duration and choices; created_at stays, so the new time becomes the offset from it. */
export function updateCheckin(db: DB, files: AttachmentFiles, id: number, { note, root, tags, values, duration, facts, timeOffset, attachments }: CheckinInput) {
  const dropped = db.transaction(() => {
    const rootId = root === null ? null : dictionaryIds(db).tag(root)
    db.prepare('UPDATE events SET time_offset = ?, note = ?, root_id = ? WHERE id = ?').run(timeOffset, note, rootId, id)
    db.prepare('DELETE FROM event_values WHERE event_id = ?').run(id)
    db.prepare('DELETE FROM event_tags WHERE event_id = ?').run(id)
    db.prepare('DELETE FROM event_facts WHERE event_id = ?').run(id)
    writeTags(db, id, tags, values, facts)
    writeDuration(db, id, duration)
    db.prepare('DELETE FROM event_versions WHERE event_id = ?').run(id)
    return setAttachments(db, files, id, attachments)
  })()
  for (const attachment of dropped) files.remove(attachment)
}

export function deleteCheckin(db: DB, files: AttachmentFiles, id: number): boolean {
  const attachments = attachmentIdsOf(db, id)
  const deleted = db.prepare('DELETE FROM events WHERE id = ?').run(id).changes > 0
  for (const attachment of attachments) files.remove(attachment)
  return deleted
}
