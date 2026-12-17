import type { DB } from './db.ts'

export interface RunningTimer {
  cardId: string
  /** The tags picked before it started; the time belongs to the record, not to one of them. */
  tags: string[]
  startedAt: number
}

export function readTimer(db: DB): RunningTimer | null {
  const row = db
    .prepare<[], { cardId: string; tags: string; startedAt: number }>('SELECT card_id AS cardId, tags, started_at AS startedAt FROM timers')
    .get()
  return row ? { cardId: row.cardId, tags: JSON.parse(row.tags) as string[], startedAt: row.startedAt } : null
}

/** Starts the one timer; false when one is running already. */
export function startTimer(db: DB, { cardId, tags, startedAt }: RunningTimer): boolean {
  return db.transaction(() => {
    if (readTimer(db)) return false
    db.prepare('INSERT INTO timers (id, card_id, tags, started_at) VALUES (1, ?, ?, ?)').run(cardId, JSON.stringify(tags), startedAt)
    return true
  })()
}

export function moveTimerStart(db: DB, startedAt: number): boolean {
  return db.prepare('UPDATE timers SET started_at = ?').run(startedAt).changes > 0
}

export function clearTimer(db: DB, cardId?: string): boolean {
  const sql = cardId === undefined ? 'DELETE FROM timers' : 'DELETE FROM timers WHERE card_id = ?'
  return db.prepare(sql).run(...(cardId === undefined ? [] : [cardId])).changes > 0
}
