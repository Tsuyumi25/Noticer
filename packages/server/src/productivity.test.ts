import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { createApp } from './app.ts'
import { AttachmentFiles } from './attachments.ts'
import { emptyConfig, memoryStore, type CardConfig } from './config.ts'
import { openDb } from './db.ts'
import type { EventRecord, EventValue } from './events.ts'
import { bandOf, buildDay, dayWindows, defaultProductivity, PRODUCTIVITY_CARD } from './productivity.ts'
import { cardCalendar } from './review.ts'

const H = 3600
const local = (d: number, h = 12) => new Date(2026, 5, d, h).getTime() / 1000
let nextId = 1
/** `tags[0]` is the card's root. */
const ev = (eventAt: number, cardId: string, tags: string[] = [], values: EventValue[] = []): EventRecord => ({
  id: nextId++, cardId, eventAt, timeOffset: 0, note: null, root: tags[0] ?? null, tags, values, duration: null, facts: {}, attachments: [], versions: [],
})
const sleep = (at: number) => ev(at, 'sleep_start', ['睡覺'])
const wake = (at: number) => ev(at, 'sleep_end', ['起床'])

const card: CardConfig = {
  id: PRODUCTIVITY_CARD,
  name: '專注',
  root: '專注',
  emoji: '⚡',
  rules: { find: { match: 'all', blocks: [] }, now: {}, back: null },
  productivity: defaultProductivity,
}
const config = { tagGroups: {}, units: { 格: { decimals: 0, step: 1 } }, tagUnits: { 專注: { unit: '格' } } }
const cells = (at: number, n: number, tags: string[] = []) => ev(at, PRODUCTIVITY_CARD, ['專注', ...tags], [{ tag: null, value: n, unit: '格' }])

describe('dayWindows', () => {
  it('starts a day from waking at the last wake that ends a main sleep, not at a nap', () => {
    const main = wake(local(2, 7))
    const events = [sleep(local(1, 23)), main, sleep(local(2, 14)), wake(local(2, 15))]
    expect(dayWindows('wake', events, local(2, 20), 1)).toEqual([{ key: `w:${main.id}`, start: main.eventAt, end: null }])
  })

  it('ends an earlier day from waking at the next main wake', () => {
    const first = wake(local(2, 7))
    const second = wake(local(3, 9))
    const events = [sleep(local(1, 23)), first, sleep(local(3, 1)), second]
    expect(dayWindows('wake', events, local(3, 12), 2)).toEqual([
      { key: `w:${first.id}`, start: first.eventAt, end: second.eventAt },
      { key: `w:${second.id}`, start: second.eventAt, end: null },
    ])
  })

  it('falls back to midnight days before any main wake, and when the last one is too old to still be awake', () => {
    const midnight = [{ key: 'd:2026-06-05', start: local(5, 0), end: local(6, 0) }]
    expect(dayWindows('wake', [], local(5, 20), 1)).toEqual(midnight)
    expect(dayWindows('wake', [sleep(local(2, 23)), wake(local(3, 7))], local(5, 20), 1)).toEqual(midnight)
    // A gap in the sleep log stays a gap even once a later wake is logged.
    expect(dayWindows('wake', [sleep(local(2, 23)), wake(local(3, 7)), sleep(local(6, 23)), wake(local(7, 7))], local(5, 20), 1)).toEqual(midnight)
  })
})

describe('buildDay', () => {
  it('adds up the day’s cells, leaves out the event being edited and takes the day’s own denominator', () => {
    const window = dayWindows('midnight', [], local(5), 1)[0]!
    const editing = cells(local(5, 15), 8)
    const events = [cells(local(4, 22), 30), cells(local(5, 10), 20, ['畫圖']), editing]
    const day = buildDay(config, card, events, window, new Map([['d:2026-06-05', 40]]), editing.id)
    expect(day).toMatchObject({ denom: 40, used: 20, entries: [{ cells: 20, tags: ['畫圖'] }] })
  })
})

describe('cardCalendar for the productivity card', () => {
  it('shows each day’s share of its own denominator, as the card does', () => {
    const events = [cells(local(4, 9), 30), cells(local(5, 10), 9), cells(local(5, 14), 28), cells(local(5, 16), 3)]
    const { card: meta, days } = cardCalendar({ ...emptyConfig, cards: [card], ...config }, card, events, local(5, 20), new Map([['d:2026-06-05', 74]]))
    expect(meta.percent).toBe(true)
    expect(days.filter((d) => d.date >= '2026-06-04').map((d) => [d.value, d.state])).toEqual([
      [60, 'good'],
      [54, 'good'],
    ])
  })
})

describe('bandOf', () => {
  it('turns green from the green threshold and purple only above the purple one', () => {
    const s = { green: 50, purple: 100 }
    expect([0, 49, 50, 100, 101].map((p) => bandOf(p, s))).toEqual(['none', 'blue', 'good', 'good', 'purple'])
  })
})

describe('productivity API', () => {
  it('keeps a changed denominator for today only and forgets it when set back to the default', async () => {
    const db = openDb(':memory:')
    const app = createApp(db, memoryStore(emptyConfig), new AttachmentFiles(mkdtempSync(join(tmpdir(), 'noticer-'))))
    const send = (method: string, path: string, body?: unknown) =>
      app.request(`/api${path}`, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })

    expect((await send('POST', '/productivity', { name: '專注', emoji: '⚡', unit: '格' })).status).toBe(201)
    expect((await send('POST', '/productivity', { name: '專注', emoji: '⚡', unit: '格' })).status).toBe(409)
    expect((await send('POST', '/checkin', { cardId: PRODUCTIVITY_CARD, note: '', tags: [], values: [{ value: 20, unit: '格' }], attachments: [] })).status).toBe(201)

    expect((await send('PUT', '/productivity/day', { denom: 40 })).status).toBe(204)
    expect(await (await send('GET', '/productivity/day')).json()).toMatchObject({ used: 20, denom: 40 })
    const yesterday = Math.floor(Date.now() / 1000) - 86400
    expect(await (await send('GET', `/productivity/day?at=${yesterday}`)).json()).toMatchObject({ used: 0, denom: 50 })

    await send('PUT', '/productivity/day', { denom: 50 })
    expect(db.prepare('SELECT COUNT(*) AS n FROM day_denominators').get()).toEqual({ n: 0 })
  })
})
