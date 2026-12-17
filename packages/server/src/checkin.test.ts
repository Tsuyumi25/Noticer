import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { createApp } from './app.ts'
import { AttachmentFiles } from './attachments.ts'
import { emptyConfig, memoryStore, type RawConfig } from './config.ts'
import { dbStore, writeDefinitions } from './configDb.ts'
import { openDb, type DB } from './db.ts'
import { listEvents } from './events.ts'
import type { CardTags } from './tags.ts'

const unjudged = { find: { match: 'all', blocks: [] }, now: {}, back: null } as const
const config = {
  ...emptyConfig,
  cards: [
    { id: 'skincare', name: '護膚', root: '護膚', emoji: '🧴', rules: unjudged },
    { id: 'sunscreen', name: '防曬', root: '護膚', emoji: '🌞', rules: unjudged, defaultTags: ['防曬'], hiddenTags: ['化妝水'] },
    { id: 'weight', name: '體重', root: '體重', emoji: '⚖️', rules: unjudged },
    { id: 'practice', name: '練習', root: '練習', emoji: '🎹', rules: unjudged, facts: ['心情'] },
  ],
  tagGroups: {
    護膚: { emoji: '🧴', groups: [{ name: '保養項目', color: '#3b82f6', tags: [{ label: '化妝水', emoji: '🧴' }, { label: '防曬', emoji: '🌞' }] }] },
    練習: {
      groups: [
        { name: '樂器', color: '#3b82f6', tags: [{ label: '鋼琴', emoji: '' }, { label: '吉他', emoji: '' }] },
        { name: '曲目', color: '#22c55e', tags: [{ label: '練習曲', emoji: '' }] },
        { name: '地點', color: '#f59e0b', tags: [{ label: '家裡', emoji: '' }] },
      ],
    },
  },
  units: {
    kg: { decimals: 1, step: 0.1 },
    回: { decimals: 0, step: 1 },
    分鐘: { decimals: 0, step: 5 },
    首: { decimals: 0, step: 1 },
  },
  tagUnits: {
    體重: { unit: 'kg' },
    練習: { unit: '回' },
    鋼琴: { unit: '分鐘' },
    吉他: { unit: '分鐘' },
    練習曲: { unit: '首' },
  },
  factInputs: {
    心情: { kind: 'choice', name: '心情', options: [{ value: '🙂', label: '不錯' }], required: true },
  },
}

/** `inDb` keeps the definitions in the database, as the app does, so renames reach the records too. */
function setup({ inDb = false } = {}) {
  const db = openDb(':memory:')
  if (inDb) writeDefinitions(db, config as RawConfig)
  const store = inDb ? dbStore(db) : memoryStore(config)
  const files = new AttachmentFiles(mkdtempSync(join(tmpdir(), 'noticer-')))
  const app = createApp(db, store, files)
  const send = (method: string, path: string, body?: unknown) =>
    app.request(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  return { db, store, files, send, app }
}

const allEvents = (db: DB) => listEvents(db, 0, Number.MAX_SAFE_INTEGER)

describe('checkin', () => {
  it("saves the card's root beside the tags someone picked, leaving the root out of them and dropping blanks", async () => {
    const { db, send } = setup()
    await send('POST', '/api/checkin', { cardId: 'sunscreen', note: '  早上 ', tags: ['乳液', '護膚', ' '] })
    expect(allEvents(db)[0]).toMatchObject({
      cardId: 'sunscreen',
      root: '護膚',
      tags: ['護膚', '乳液'],
      values: [],
      note: '早上',
      timeOffset: 0,
    })
  })

  it('backdates event_at by the offset and refuses times in the future', async () => {
    const { db, send } = setup()
    const before = Math.floor(Date.now() / 1000)
    await send('POST', '/api/checkin', { cardId: 'skincare', note: '', tags: [], timeOffset: -3 * 3600 })
    const [event] = allEvents(db)
    expect(event?.timeOffset).toBe(-3 * 3600)
    expect(event!.eventAt - (before - 3 * 3600)).toBeLessThanOrEqual(1)
    expect((await send('POST', '/api/checkin', { cardId: 'skincare', note: '', tags: [], timeOffset: 60 })).status).toBe(400)
    expect(allEvents(db)).toHaveLength(1)
  })

  it('reuses an existing tag instead of creating a duplicate', async () => {
    const { db, send } = setup()
    await send('POST', '/api/checkin', { cardId: 'skincare', note: '', tags: [] })
    await send('POST', '/api/checkin', { cardId: 'skincare', note: '', tags: [] })
    expect(db.prepare('SELECT COUNT(*) AS n FROM tags_dict').get()).toEqual({ n: 1 })
  })

  it('refuses unknown cards and a missing required choice', async () => {
    const { db, send } = setup()
    expect((await send('POST', '/api/checkin', { cardId: 'nope', note: '', tags: [] })).status).toBe(404)
    expect((await send('POST', '/api/checkin', { cardId: 'practice', note: '', tags: [] })).status).toBe(422)
    expect(allEvents(db)).toEqual([])
  })
})

describe('new cards', () => {
  const createdId = async (res: Response) => z.object({ id: z.string() }).parse(await res.json()).id

  it('lock in the chosen root and start with the other tags picked, judging nothing yet', async () => {
    const { db, store, send } = setup()
    const res = await send('POST', '/api/cards', { name: '陶藝', emoji: '🏺', root: '陶藝', defaultTags: ['陶藝', ' 拉坯', '拉坯', ''] })
    expect(res.status).toBe(201)
    const id = await createdId(res)
    expect(store.read().cards.at(-1)).toEqual({ id, name: '陶藝', emoji: '🏺', root: '陶藝', defaultTags: ['拉坯'], rules: unjudged })
    await send('POST', '/api/checkin', { cardId: id, note: '', tags: [] })
    expect(allEvents(db)[0]).toMatchObject({ cardId: id, tags: ['陶藝'] })
  })

  it("copy a card with the same root: its hidden tags, choices and rules come along, and a root's list stays shared", async () => {
    const { store, send } = setup()
    const judged = { ...unjudged, now: { late: { warn: 3600, danger: 7200 } } }
    await send('PUT', '/api/cards/practice/rules', judged)
    const id = await createdId(await send('POST', '/api/cards', { name: '練吉他', emoji: '🎸', root: '練習', defaultTags: ['吉他'], copyOf: 'practice' }))
    expect(store.read().cards.find((k) => k.id === id)).toMatchObject({ facts: ['心情'], rules: judged, defaultTags: ['吉他'] })
    const nightId = await createdId(await send('POST', '/api/cards', { name: '晚上防曬', emoji: '🌙', root: '護膚', defaultTags: [], copyOf: 'sunscreen' }))
    const night = store.read().cards.find((k) => k.id === nightId)
    expect(night).toMatchObject({ hiddenTags: ['化妝水'] })
    expect(night).not.toHaveProperty('defaultTags')
    expect(store.read().tagGroups['護膚']?.groups).toHaveLength(1)
  })

  it('refuse a copy under another root, an unknown card to copy, a blank name or root, and a tag that carries a number', async () => {
    const { store, send } = setup()
    expect((await send('POST', '/api/cards', { name: 'x', emoji: '🙂', root: '體重', defaultTags: [], copyOf: 'practice' })).status).toBe(400)
    expect((await send('POST', '/api/cards', { name: 'x', emoji: '🙂', root: '體重', defaultTags: [], copyOf: 'nope' })).status).toBe(404)
    expect((await send('POST', '/api/cards', { name: ' ', emoji: '🙂', root: '體重', defaultTags: [] })).status).toBe(400)
    expect((await send('POST', '/api/cards', { name: 'x', emoji: '🙂', root: '', defaultTags: [] })).status).toBe(400)
    expect((await send('POST', '/api/cards', { name: 'x', emoji: '🙂', root: '鋼琴', defaultTags: [] })).status).toBe(400)
    expect(store.read().cards).toHaveLength(4)
  })
})

describe('changing a card', () => {
  it('renames and re-emojis a card without touching its root or rules, and refuses a blank name or an unknown card', async () => {
    const { store, send } = setup()
    expect((await send('PUT', '/api/cards/sunscreen', { name: ' 早晚防曬 ', emoji: '🧴' })).status).toBe(204)
    expect(store.read().cards.find((k) => k.id === 'sunscreen')).toMatchObject({ name: '早晚防曬', emoji: '🧴', root: '護膚', defaultTags: ['防曬'] })
    expect((await send('PUT', '/api/cards/sunscreen', { name: ' ', emoji: '🧴' })).status).toBe(400)
    expect((await send('PUT', '/api/cards/nope', { name: 'x', emoji: '🙂' })).status).toBe(404)
    expect(store.read().cards.find((k) => k.id === 'sunscreen')?.name).toBe('早晚防曬')
  })

  it("deletes a card but keeps its records as quick notes with their tags, so another card on the same root still counts them", async () => {
    const { db, store, send } = setup()
    await send('POST', '/api/checkin', { cardId: 'sunscreen', note: '早上', tags: ['防曬'] })
    await send('POST', '/api/checkin', { cardId: 'skincare', note: '', tags: [] })
    await send('PUT', '/api/layout', { ...store.read().layout, pins: { sunscreen: { side: 'left', fx: 0, fy: 0 }, skincare: { side: 'left', fx: 1, fy: 0 } } })
    const res = await send('DELETE', '/api/cards/sunscreen')
    expect(await res.json()).toEqual({ moved: 1 })
    expect(store.read().cards.map((k) => k.id)).toEqual(['skincare', 'weight', 'practice'])
    expect(Object.keys(store.read().layout.pins)).toEqual(['skincare'])
    expect(allEvents(db).map((e) => [e.cardId, e.tags, e.note])).toEqual([
      ['pure', ['護膚', '防曬'], '早上'],
      ['skincare', ['護膚'], null],
    ])
    const calendar = await (await send('GET', '/api/cards/skincare/calendar')).json()
    expect(calendar.days.at(-1)).toMatchObject({ value: 2, state: 'logged' })
    expect((await send('DELETE', '/api/cards/sunscreen')).status).toBe(404)
  })
})

describe('editing an event', () => {
  async function recorded() {
    const ctx = setup()
    await ctx.send('POST', '/api/checkin', { cardId: 'practice', note: '早上', tags: ['鋼琴'], values: [{ tag: '鋼琴', value: 20, unit: '分鐘' }], facts: { 心情: '🙂' } })
    return { ...ctx, event: allEvents(ctx.db)[0]! }
  }

  it('replaces note, time, tags, numbers and choices, keeping the card tag', async () => {
    const { db, send, event } = await recorded()
    const eventAt = event.eventAt - 5 * 3600
    const res = await send('PUT', `/api/events/${event.id}`, { note: ' ', tags: ['吉他'], values: [{ tag: '吉他', value: 15, unit: '分鐘' }], eventAt, facts: { 心情: '🙂' } })
    expect(res.status).toBe(204)
    expect(allEvents(db)).toEqual([
      expect.objectContaining({
        id: event.id,
        eventAt,
        timeOffset: -5 * 3600,
        note: null,
        root: '練習',
        tags: ['練習', '吉他'],
        values: [{ tag: '吉他', value: 15, unit: '分鐘' }],
        facts: { 心情: '🙂' },
      }),
    ])
  })

  it('refuses a future time, a unit there is not, a number on a tag it does not carry, and unknown events', async () => {
    const { db, send, event } = await recorded()
    const body = { note: '', tags: ['鋼琴'], values: [{ tag: '鋼琴', value: 20, unit: '分鐘' }], eventAt: event.eventAt, facts: { 心情: '🙂' } }
    expect((await send('PUT', `/api/events/${event.id}`, { ...body, eventAt: event.eventAt + 3600 })).status).toBe(400)
    expect((await send('PUT', `/api/events/${event.id}`, { ...body, values: [{ tag: '鋼琴', value: 5, unit: '公里' }] })).status).toBe(400)
    expect((await send('PUT', `/api/events/${event.id}`, { ...body, values: [{ tag: '吉他', value: 5, unit: '分鐘' }] })).status).toBe(400)
    expect((await send('PUT', `/api/events/${event.id + 1}`, body)).status).toBe(404)
    expect(allEvents(db)).toEqual([event])
  })

  it('deletes an event with its tags, numbers and choices, once', async () => {
    const { db, send, event } = await recorded()
    expect((await send('DELETE', `/api/events/${event.id}`)).status).toBe(204)
    expect((await send('DELETE', `/api/events/${event.id}`)).status).toBe(404)
    expect(allEvents(db)).toEqual([])
    expect(
      db.prepare('SELECT (SELECT COUNT(*) FROM event_tags) + (SELECT COUNT(*) FROM event_values) + (SELECT COUNT(*) FROM event_facts) AS n').get(),
    ).toEqual({ n: 0 })
  })
})

describe('events in conflict', () => {
  async function conflicted() {
    const ctx = setup()
    await ctx.send('POST', '/api/checkin', { cardId: 'practice', note: '早上', tags: ['鋼琴'], values: [{ tag: '鋼琴', value: 20, unit: '分鐘' }], facts: { 心情: '🙂' } })
    const event = allEvents(ctx.db)[0]!
    const insert = ctx.db.prepare(
      'INSERT INTO event_versions (event_id, device, edited_at, shown, deleted, event_at, note, tags, amounts, facts) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    insert.run(event.id, '平板', 200, 0, 1, null, null, '[]', '[]', '{}')
    insert.run(event.id, '手機', 100, 1, 0, event.eventAt, '早上', '["練習","鋼琴"]', '[{"tag":"鋼琴","value":20,"unit":"分鐘"}]', '{"心情":"🙂"}')
    return { ...ctx, event }
  }
  const conflicts = async (send: ReturnType<typeof setup>['send']) => (await send('GET', '/api/conflicts')).json() as Promise<{ id: number; versions: unknown[] }[]>

  it('carry every version, the shown one first, and are listed until a save settles them', async () => {
    const { db, send, event } = await conflicted()
    expect((await conflicts(send)).map((e) => e.id)).toEqual([event.id])
    expect(allEvents(db)[0]!.versions).toEqual([
      expect.objectContaining({
        device: '手機',
        shown: true,
        deleted: false,
        note: '早上',
        tags: ['練習', '鋼琴'],
        values: [{ tag: '鋼琴', value: 20, unit: '分鐘' }],
        facts: { 心情: '🙂' },
      }),
      expect.objectContaining({ device: '平板', shown: false, deleted: true, eventAt: null }),
    ])
    await send('PUT', `/api/events/${event.id}`, { note: '早上', tags: ['鋼琴'], values: [{ tag: '鋼琴', value: 25, unit: '分鐘' }], eventAt: event.eventAt, facts: { 心情: '🙂' } })
    expect(await conflicts(send)).toEqual([])
    expect(allEvents(db)[0]!.versions).toEqual([])
  })

  it('go away with the event when it is deleted', async () => {
    const { db, send, event } = await conflicted()
    await send('DELETE', `/api/events/${event.id}`)
    expect(await conflicts(send)).toEqual([])
    expect(db.prepare('SELECT COUNT(*) AS n FROM event_versions').get()).toEqual({ n: 0 })
  })
})

describe('attachments', () => {
  const attachmentSchema = z.object({ id: z.string(), name: z.string(), type: z.string(), size: z.number(), thumb: z.boolean(), width: z.number().nullable(), height: z.number().nullable() })
  async function upload(app: ReturnType<typeof setup>['app'], name: string, type: string, body: string, thumb?: string, size?: { width: number; height: number }) {
    const form = new FormData()
    form.set('file', new File([body], name, { type }))
    if (thumb !== undefined) form.set('thumb', new File([thumb], 'thumb.jpg', { type: 'image/jpeg' }))
    if (size) {
      form.set('width', String(size.width))
      form.set('height', String(size.height))
    }
    const res = await app.request('/api/attachments', { method: 'POST', body: form })
    expect(res.status).toBe(201)
    return attachmentSchema.parse(await res.json())
  }

  it('keep any file with a checkin, in order, and send it back whole or by byte range', async () => {
    const { db, send, app } = setup()
    const photo = await upload(app, '午餐.jpg', 'image/jpeg', 'jpeg-bytes', 'small', { width: 1200, height: 900 })
    const archive = await upload(app, '收據.zip', 'application/zip', '0123456789')
    await send('POST', '/api/checkin', { cardId: 'skincare', note: '', tags: [], attachments: [archive.id, photo.id] })
    expect(allEvents(db)[0]?.attachments).toEqual([
      { id: archive.id, name: '收據.zip', type: 'application/zip', size: 10, thumb: false, width: null, height: null },
      { id: photo.id, name: '午餐.jpg', type: 'image/jpeg', size: 10, thumb: true, width: 1200, height: 900 },
    ])
    const whole = await app.request(`/api/attachments/${photo.id}`)
    expect(whole.headers.get('content-type')).toBe('image/jpeg')
    expect(whole.headers.get('content-disposition')).toMatch(/^inline/)
    expect(await whole.text()).toBe('jpeg-bytes')
    expect(await (await app.request(`/api/attachments/${photo.id}/thumb`)).text()).toBe('small')
    const part = await app.request(`/api/attachments/${archive.id}`, { headers: { range: 'bytes=2-5' } })
    expect(part.status).toBe(206)
    expect(part.headers.get('content-range')).toBe('bytes 2-5/10')
    expect(part.headers.get('content-disposition')).toMatch(/^attachment/)
    expect(await part.text()).toBe('2345')
  })

  it('offer a page the browser could run as a download, never in place', async () => {
    const { app } = setup()
    const page = await upload(app, 'x.html', 'text/html', '<script>1</script>')
    const res = await app.request(`/api/attachments/${page.id}`)
    expect(res.headers.get('content-disposition')).toMatch(/^attachment/)
    expect(res.headers.get('x-content-type-options')).toBe('nosniff')
  })

  it('delete the files an edit leaves out or a deleted event carried', async () => {
    const { db, files, send, app } = setup()
    const kept = await upload(app, 'a.txt', 'text/plain', 'a')
    const dropped = await upload(app, 'b.txt', 'text/plain', 'b')
    await send('POST', '/api/checkin', { cardId: 'skincare', note: '', tags: [], attachments: [kept.id, dropped.id] })
    const [event] = allEvents(db)
    await send('PUT', `/api/events/${event!.id}`, { note: '', tags: [], eventAt: event!.eventAt, attachments: [kept.id] })
    expect(allEvents(db)[0]?.attachments.map((a) => a.id)).toEqual([kept.id])
    expect((await app.request(`/api/attachments/${dropped.id}`)).status).toBe(404)
    expect(existsSync(files.file(dropped.id))).toBe(false)
    await send('DELETE', `/api/events/${event!.id}`)
    expect(existsSync(files.file(kept.id))).toBe(false)
  })

  it("refuse ids that are no upload or already another event's", async () => {
    const { db, send, app } = setup()
    const taken = await upload(app, 'a.txt', 'text/plain', 'a')
    await send('POST', '/api/checkin', { cardId: 'skincare', note: '', tags: [], attachments: [taken.id] })
    expect((await send('POST', '/api/checkin', { cardId: 'skincare', note: '', tags: [], attachments: [taken.id] })).status).toBe(400)
    expect((await send('POST', '/api/checkin', { cardId: 'skincare', note: '', tags: [], attachments: ['nope'] })).status).toBe(400)
    expect(allEvents(db)).toHaveLength(1)
  })

  it('list every picture and video, newest event first, leaving other files out', async () => {
    const { send, app } = setup()
    const older = await upload(app, 'a.jpg', 'image/jpeg', 'a', 't')
    const zip = await upload(app, 'b.zip', 'application/zip', 'b')
    await send('POST', '/api/checkin', { cardId: 'skincare', note: '', tags: [], timeOffset: -3600, attachments: [older.id, zip.id] })
    const clip = await upload(app, 'c.webm', 'video/webm', 'c')
    const photo = await upload(app, 'd.png', 'image/png', 'd')
    await send('POST', '/api/checkin', { cardId: 'skincare', note: '', tags: [], attachments: [clip.id, photo.id] })
    const media = z.array(attachmentSchema.extend({ eventId: z.number(), eventAt: z.number() })).parse(await (await send('GET', '/api/media')).json())
    expect(media.map((m) => m.name)).toEqual(['c.webm', 'd.png', 'a.jpg'])
  })
})

describe('search', () => {
  const pageSchema = z.object({
    events: z.array(z.object({ note: z.string().nullable(), tags: z.array(z.string()) })),
    total: z.number().nullable(),
    next: z.object({ eventAt: z.number(), id: z.number() }).nullable(),
  })
  const page = async (send: ReturnType<typeof setup>['send'], query: string) => pageSchema.parse(await (await send('GET', `/api/search?${query}`)).json())

  it('finds a word in notes or tags, newest first, taking % and _ literally', async () => {
    const { send } = setup()
    await send('POST', '/api/checkin', { cardId: 'skincare', note: '試用新的乳液', tags: [], timeOffset: -7200 })
    await send('POST', '/api/checkin', { cardId: 'skincare', note: '', tags: ['乳液'], timeOffset: -3600 })
    await send('POST', '/api/checkin', { cardId: 'skincare', note: '100% 天然', tags: [] })
    await send('POST', '/api/checkin', { cardId: 'weight', note: '一般', tags: [] })
    const find = async (q: string) => (await page(send, `q=${encodeURIComponent(q)}`)).events
    expect((await find('乳液')).map((e) => e.note)).toEqual([null, '試用新的乳液'])
    expect((await find('%')).map((e) => e.note)).toEqual(['100% 天然'])
    expect(await find('_')).toEqual([])
    expect((await send('GET', '/api/search?q=%20')).status).toBe(400)
  })

  it('hands every match out page by page, each page picking up just older than the last, with the count up front', async () => {
    const { send } = setup()
    for (const hours of [5, 4, 3, 2, 1]) await send('POST', '/api/checkin', { cardId: 'skincare', note: `第${hours}次乳液`, tags: [], timeOffset: -hours * 3600 })
    const first = await page(send, 'q=乳液&limit=2')
    expect(first).toMatchObject({ total: 5, events: [{ note: '第1次乳液' }, { note: '第2次乳液' }] })
    const second = await page(send, `q=乳液&limit=2&after=${first.next!.eventAt}:${first.next!.id}`)
    expect(second).toMatchObject({ total: null, events: [{ note: '第3次乳液' }, { note: '第4次乳液' }] })
    const last = await page(send, `q=乳液&limit=2&after=${second.next!.eventAt}:${second.next!.id}`)
    expect(last).toMatchObject({ events: [{ note: '第5次乳液' }], next: null })
  })
})

describe('day counts', () => {
  it('count entries per local day, the same days the journal shows them on, oldest first', async () => {
    const { db, send } = setup()
    for (const offset of [-3 * 86400, -3 * 86400 + 60, -86400, 0]) await send('POST', '/api/checkin', { cardId: 'skincare', note: '', tags: [], timeOffset: offset })
    const perDay = new Map<string, number>()
    for (const e of allEvents(db)) {
      const key = new Date(e.eventAt * 1000).toLocaleDateString('sv-SE')
      perDay.set(key, (perDay.get(key) ?? 0) + 1)
    }
    const counts = z.array(z.object({ date: z.string(), count: z.number() })).parse(await (await send('GET', '/api/days')).json())
    expect(counts).toEqual([...perDay].sort(([a], [b]) => a.localeCompare(b)).map(([date, count]) => ({ date, count })))
  })
})

describe('quick notes', () => {
  it('write only the tags picked, under the reserved id, with no root and no values', async () => {
    const { db, send } = setup()
    expect((await send('POST', '/api/checkin', { cardId: 'pure', note: ' 試了陶藝 ', tags: [' 陶藝', '護膚', '陶藝', ''] })).status).toBe(201)
    expect((await send('POST', '/api/checkin', { cardId: 'pure', note: '', tags: ['體重'], values: [{ tag: '體重', value: 50, unit: 'kg' }] })).status).toBe(400)
    expect(allEvents(db)).toEqual([
      expect.objectContaining({ cardId: 'pure', root: null, tags: ['陶藝', '護膚'], values: [], note: '試了陶藝', facts: {} }),
    ])
  })

  it('stay quick notes when edited, gaining no card tag', async () => {
    const { db, send } = setup()
    await send('POST', '/api/checkin', { cardId: 'pure', note: '', tags: ['陶藝'] })
    const [event] = allEvents(db)
    expect((await send('PUT', `/api/events/${event!.id}`, { note: '', tags: ['陶藝', '拉坯'], eventAt: event!.eventAt })).status).toBe(204)
    expect(allEvents(db)[0]).toMatchObject({ cardId: 'pure', root: null, tags: ['陶藝', '拉坯'] })
  })

  it('offer every root to start from, and a root its pinned groups and the tags seen with it', async () => {
    const { send } = setup()
    await send('POST', '/api/checkin', { cardId: 'skincare', note: '', tags: ['乳液'] })
    await send('POST', '/api/checkin', { cardId: 'pure', note: '', tags: ['陶藝'] })
    const pure = await (await send('GET', '/api/pure')).json()
    expect(pure.roots.map((r: { tag: string }) => r.tag)).toEqual(['護膚', '體重', '練習'])
    expect(pure.tags).toEqual(expect.arrayContaining(['護膚', '乳液', '陶藝']))
    const root = await (await send('GET', `/api/roots/${encodeURIComponent('護膚')}/tags`)).json()
    expect(root).toMatchObject({ groups: [{ name: '保養項目' }], ungrouped: ['乳液'] })
  })

  it('refuse a config that gives a card the reserved id', () => {
    expect(() => memoryStore({ ...config, cards: [...config.cards, { id: 'pure', name: '隨手記', root: '隨手記', emoji: '📝', rules: unjudged }] }).read()).toThrow(/kept for quick notes/)
  })
})

describe('numbers and units', () => {
  const post = (
    send: ReturnType<typeof setup>['send'],
    cardId: string,
    tags: string[],
    values: unknown[] = [],
    facts: Record<string, string> = {},
  ) => send('POST', '/api/checkin', { cardId, note: '', tags, values, facts })

  it('stores the record’s own number and one for each item, with the units from the dictionary and the answers beside them', async () => {
    const { db, send } = setup()
    await post(send, 'weight', [], [{ value: 50.5, unit: 'kg' }])
    await post(
      send,
      'practice',
      ['鋼琴', '家裡', '吉他'],
      [{ value: 2, unit: '回' }, { tag: '鋼琴', value: 20, unit: '分鐘' }, { tag: '吉他', value: 10, unit: '分鐘' }],
      { 心情: '🙂' },
    )
    expect(
      db
        .prepare(
          `SELECT v.event_id AS event, (SELECT t.name FROM tags_dict t WHERE t.id = v.tag_id) AS tag, u.name AS unit, v.value
           FROM event_values v JOIN unit_dict u ON u.id = v.unit_id ORDER BY v.id`,
        )
        .all(),
    ).toEqual([
      { event: 1, tag: null, unit: 'kg', value: 50.5 },
      { event: 2, tag: null, unit: '回', value: 2 },
      { event: 2, tag: '鋼琴', unit: '分鐘', value: 20 },
      { event: 2, tag: '吉他', unit: '分鐘', value: 10 },
    ])
    expect(db.prepare('SELECT event_id, key, value FROM event_facts').all()).toEqual([{ event_id: 2, key: '心情', value: '🙂' }])
    expect(allEvents(db)[1]).toMatchObject({
      tags: ['練習', '鋼琴', '家裡', '吉他'],
      values: [
        { tag: null, value: 2, unit: '回' },
        { tag: '鋼琴', value: 20, unit: '分鐘' },
        { tag: '吉他', value: 10, unit: '分鐘' },
      ],
    })
  })

  it('rejects extra decimals, negatives, a unit there is not, a tag it does not carry, and a second number on one owner', async () => {
    const { db, send } = setup()
    expect((await post(send, 'weight', [], [{ value: 50.25, unit: 'kg' }])).status).toBe(400)
    expect((await post(send, 'weight', [], [{ value: -1, unit: 'kg' }])).status).toBe(400)
    expect((await post(send, 'practice', ['鋼琴'], [{ tag: '鋼琴', value: 3, unit: '公里' }], { 心情: '🙂' })).status).toBe(400)
    expect((await post(send, 'practice', ['鋼琴'], [{ tag: '吉他', value: 5, unit: '分鐘' }], { 心情: '🙂' })).status).toBe(400)
    expect(
      (await post(send, 'practice', ['鋼琴'], [{ tag: '鋼琴', value: 5, unit: '分鐘' }, { tag: '鋼琴', value: 3, unit: '首' }], { 心情: '🙂' })).status,
    ).toBe(400)
    expect((await post(send, 'practice', ['鋼琴'], [{ value: 5, unit: '回' }, { value: 3, unit: '回' }], { 心情: '🙂' })).status).toBe(400)
    expect((await post(send, 'practice', ['鋼琴'], [{ tag: '鋼琴', value: 5, unit: '分鐘' }], { 心情: '😡' })).status).toBe(400)
    expect((await post(send, 'practice', ['鋼琴'], [], { 心情: '🙂' })).status).toBe(201)
    expect(allEvents(db)).toHaveLength(1)
  })

  it('takes a number on any tag the record carries and on the record itself, in any unit, and keeps the unit it came in', async () => {
    const { db, send } = setup()
    expect((await post(send, 'practice', ['鋼琴', '家裡'], [{ value: 30, unit: '分鐘' }, { tag: '鋼琴', value: 3, unit: '首' }, { tag: '家裡', value: 2, unit: '回' }], { 心情: '🙂' })).status).toBe(201)
    expect(allEvents(db)[0]?.values).toEqual([
      { tag: null, value: 30, unit: '分鐘' },
      { tag: '鋼琴', value: 3, unit: '首' },
      { tag: '家裡', value: 2, unit: '回' },
    ])
  })

  it('starts the card’s own number at the latest by when it happened, offering the ones that come back most', async () => {
    const { send } = setup()
    await post(send, 'weight', [], [{ value: 50.4, unit: 'kg' }])
    for (const [i, kg] of [50.6, 50.1, 50.6, 51].entries()) {
      await send('POST', '/api/checkin', { cardId: 'weight', note: '', tags: [], values: [{ value: kg, unit: 'kg' }], timeOffset: -86400 * (i + 1) })
    }
    const { items } = await (await send('GET', '/api/cards/weight/inputs')).json()
    expect(items).toEqual([{ tag: '體重', unit: 'kg', decimals: 1, step: 0.1, default: 50.4, candidates: [50.6, 50.4, 50.1, 51] }])
  })

  it('brings a tag back at its latest number, offers its usual ones, lends a never-recorded tag those of its unit, and keeps the card’s own apart', async () => {
    const { send } = setup()
    for (const v of [20, 20]) await post(send, 'practice', ['鋼琴'], [{ tag: '鋼琴', value: v, unit: '分鐘' }], { 心情: '🙂' })
    await post(send, 'practice', ['鋼琴', '練習曲'], [{ value: 1, unit: '回' }, { tag: '鋼琴', value: 10, unit: '分鐘' }, { tag: '練習曲', value: 2, unit: '首' }], { 心情: '🙂' })
    const { items } = await (await send('GET', '/api/cards/practice/inputs')).json()
    expect(items).toEqual([
      { tag: '練習', unit: '回', decimals: 0, step: 1, default: 1, candidates: [1] },
      { tag: '鋼琴', unit: '分鐘', decimals: 0, step: 5, default: 10, candidates: [20, 10] },
      { tag: '吉他', unit: '分鐘', decimals: 0, step: 5, default: null, candidates: [20, 10] },
      { tag: '練習曲', unit: '首', decimals: 0, step: 1, default: 2, candidates: [2] },
    ])
  })

  it('gives a tag a number from now on or takes it away, but keeps a unit a card still measures', async () => {
    const { db, store, send } = setup()
    const unit = (tag: string, name: string | null) => send('PUT', `/api/tag-units/${encodeURIComponent(tag)}`, { unit: name })
    expect((await unit('家裡', '公里')).status).toBe(404)
    expect((await unit('家裡', '回')).status).toBe(204)
    expect(store.read().tagUnits['家裡']).toEqual({ unit: '回' })
    expect((await unit('練習', '分鐘')).status).toBe(400)
    expect((await unit('練習', null)).status).toBe(204)
    expect((await post(send, 'practice', ['家裡'], [{ tag: '家裡', value: 2, unit: '回' }], { 心情: '🙂' })).status).toBe(201)
    const judged = { ...unjudged, back: { span: 'day', measure: { kind: 'total', unit: '首' }, want: { kind: 'atLeast', n: 1 } } }
    expect((await send('PUT', '/api/cards/practice/rules', judged)).status).toBe(204)
    expect((await unit('練習曲', null)).status).toBe(422)
    expect((await unit('練習曲', '回')).status).toBe(422)
    expect((await unit('家裡', null)).status).toBe(204)
    expect(store.read().tagUnits).not.toHaveProperty('家裡')
    expect(allEvents(db)[0]?.values).toEqual([{ tag: '家裡', value: 2, unit: '回' }])
  })

  it('makes a new unit once, kept at a step its decimals can show', async () => {
    const { store, send } = setup()
    const create = (name: string, decimals: number, step: number) => send('POST', '/api/units', { name, unit: { decimals, step } })
    expect((await create('公里', 1, 0.5)).status).toBe(201)
    expect(store.read().units['公里']).toEqual({ decimals: 1, step: 0.5 })
    expect((await create('公里', 0, 1)).status).toBe(409)
    expect((await create('杯', 0, 0.5)).status).toBe(400)
    expect(store.read().units).not.toHaveProperty('杯')
  })

  it('renames a unit everywhere, the numbers recorded in it included, and changes its step, but takes no name another unit has', async () => {
    const { db, store, send } = setup({ inDb: true })
    await post(send, 'practice', ['鋼琴'], [{ tag: '鋼琴', value: 20, unit: '分鐘' }], { 心情: '🙂' })
    const judged = { ...unjudged, back: { span: 'day', measure: { kind: 'total', unit: '分鐘' }, want: { kind: 'atLeast', n: 20 } } }
    await send('PUT', '/api/cards/practice/rules', judged)
    const edit = (from: string, name: string, step: number) => send('PUT', `/api/units/${encodeURIComponent(from)}`, { name, unit: { decimals: 0, step } })
    expect((await edit('分鐘', '首', 5)).status).toBe(409)
    expect((await edit('分鐘', 'min', 10)).status).toBe(204)
    const config = store.read()
    expect(config.units.min).toEqual({ decimals: 0, step: 10 })
    expect(config.units).not.toHaveProperty('分鐘')
    expect(config.tagUnits['鋼琴']).toEqual({ unit: 'min' })
    expect(config.cards.find((c) => c.id === 'practice')?.rules.back?.measure).toEqual({ kind: 'total', unit: 'min' })
    expect(allEvents(db)[0]?.values).toEqual([{ tag: '鋼琴', value: 20, unit: 'min' }])
  })

  it('refuses a config whose card names an undefined fact or measures a unit its root does not offer', () => {
    expect(() => memoryStore({ ...config, cards: [{ id: 'x', name: 'x', root: 'x', emoji: 'x', rules: unjudged, facts: ['nope'] }] }).read()).toThrow(/unknown fact nope/)
    const measuring = { ...unjudged, back: { span: 'day', measure: { kind: 'total', unit: '公里' }, want: { kind: 'atLeast', n: 1 } } }
    expect(() => memoryStore({ ...config, cards: [{ id: 'x', name: 'x', root: '練習', emoji: 'x', rules: measuring }] }).read()).toThrow(/measures 公里/)
  })
})

describe('card tags', () => {
  it("lists the shared root's groups, this card's settings, and history tags outside any group", async () => {
    const { send } = setup()
    await send('POST', '/api/checkin', { cardId: 'skincare', note: '', tags: ['乳液', '面膜'] })
    await send('POST', '/api/checkin', { cardId: 'sunscreen', note: '', tags: ['乳液', '化妝水'] })
    const tags = (await (await send('GET', '/api/cards/sunscreen/tags')).json()) as CardTags
    expect(tags).toMatchObject({ root: '護膚', hidden: ['化妝水'], defaults: ['防曬'], ungrouped: ['乳液', '面膜'] })
    expect(tags.groups[0]?.name).toBe('保養項目')
  })

  it('persists group edits for every card sharing the root', async () => {
    const { store, send } = setup()
    const groups = [
      { name: '早上', color: '#000', tags: [{ label: '防曬', emoji: '🌞' }] },
      { name: '保養項目', color: '#3b82f6', tags: [{ label: '化妝水', emoji: '' }] },
    ]
    expect((await send('PUT', `/api/tag-groups/${encodeURIComponent('護膚')}`, { groups })).status).toBe(204)
    expect(store.read().tagGroups['護膚']).toEqual({ emoji: '🧴', groups })
    const skincare = (await (await send('GET', '/api/cards/skincare/tags')).json()) as CardTags
    expect(skincare.groups.map((g) => g.name)).toEqual(['早上', '保養項目'])
  })

  it('rejects a tag placed in two groups and roots no card uses', async () => {
    const { store, send } = setup()
    const dup = [
      { name: 'a', color: '', tags: [{ label: '化妝水', emoji: '' }] },
      { name: 'b', color: '', tags: [{ label: '化妝水', emoji: '' }] },
    ]
    expect((await send('PUT', `/api/tag-groups/${encodeURIComponent('護膚')}`, { groups: dup })).status).toBe(400)
    expect((await send('PUT', '/api/tag-groups/nowhere', { groups: [] })).status).toBe(404)
    expect(store.read().tagGroups['護膚']?.groups[0]?.name).toBe('保養項目')
  })

  it('saves hidden and default tags on that card only', async () => {
    const { store, send } = setup()
    await send('PUT', '/api/cards/skincare/tag-settings', { hiddenTags: ['防曬'], defaultTags: ['化妝水'] })
    const [skincare, sunscreen] = store.read().cards
    expect(skincare).toMatchObject({ hiddenTags: ['防曬'], defaultTags: ['化妝水'] })
    expect(sunscreen).toMatchObject({ hiddenTags: ['化妝水'], defaultTags: ['防曬'] })
  })

  it('keeps a note on the tag itself, shown to every card that can show the tag, and drops it when emptied', async () => {
    const { store, send } = setup()
    const note = (tag: string, text: string) => send('PUT', `/api/tag-notes/${encodeURIComponent(tag)}`, { note: text })
    expect((await note('化妝水', '  早晚各一次\n洗完臉 ')).status).toBe(204)
    const notesOf = async (cardId: string) => {
      const tags = (await (await send('GET', `/api/cards/${cardId}/tags`)).json()) as CardTags
      return tags.notes
    }
    expect(await notesOf('skincare')).toEqual({ 化妝水: '早晚各一次\n洗完臉' })
    expect(await notesOf('sunscreen')).toEqual({ 化妝水: '早晚各一次\n洗完臉' })
    expect(await notesOf('practice')).toEqual({})
    await note('化妝水', '   ')
    expect(store.read().tagNotes).toEqual({})
  })
})

describe('layout', () => {
  it('starts as a centred stack at normal size with nothing pinned, and keeps the arrangement, sizes, alignment and pins it is given', async () => {
    const { store, send } = setup()
    expect(store.read().layout).toEqual({ arrangement: 'stack', cardScale: 1, maxScale: 1.35, align: 'center', pins: {} })
    const layout = { arrangement: 'sections', cardScale: 1.2, maxScale: 1.5, align: 'left', pins: { practice: { side: 'right', fx: 0.25, fy: 0 } } }
    expect((await send('PUT', '/api/layout', layout)).status).toBe(204)
    expect(store.read().layout).toEqual(layout)
  })

  it('refuses an out-of-range size, an unknown alignment or a pin off the board, and leaves the saved layout alone', async () => {
    const { store, send } = setup()
    const saved = { arrangement: 'stack', cardScale: 1, maxScale: 1.2, align: 'right', pins: {} }
    await send('PUT', '/api/layout', saved)
    const bad = [{ cardScale: 0.7 }, { cardScale: 1.7 }, { maxScale: 2 }, { maxScale: 0.9 }, { align: 'top' }, { pins: { practice: { side: 'left', fx: 0, fy: 1.5 } } }]
    for (const change of bad) {
      expect((await send('PUT', '/api/layout', { ...saved, ...change })).status).toBe(400)
    }
    expect(store.read().layout).toEqual(saved)
  })
})

describe('strip style', () => {
  it('starts as thick colour blocks with today on the right and keeps the look, border and side it is given', async () => {
    const { store, send } = setup()
    expect(store.read().strip).toEqual({ look: 'blend', weight: 'thick', side: 'right' })
    const strip = { look: 'cells', weight: 'thin', side: 'left' }
    expect((await send('PUT', '/api/strip', strip)).status).toBe(204)
    expect(store.read().strip).toEqual(strip)
  })

  it('refuses an unknown look, border or side, and leaves the saved style alone', async () => {
    const { store, send } = setup()
    const saved = { look: 'thin', weight: 'thick', side: 'left' }
    await send('PUT', '/api/strip', saved)
    for (const bad of [{ look: 'gradient' }, { weight: 'mixed' }, { side: 'center' }]) {
      expect((await send('PUT', '/api/strip', { ...saved, ...bad })).status).toBe(400)
    }
    expect(store.read().strip).toEqual(saved)
  })
})

describe('appearance', () => {
  it('starts indigo with a colour-only tab, two-line cards and state words in the corner, and keeps the appearance it is given', async () => {
    const { store, send } = setup()
    expect(store.read().appearance).toEqual({ palette: 'indigo', indicator: 'color', cardLayout: 'two', statusWord: 'corner' })
    const appearance = { palette: 'sky', indicator: 'pill', cardLayout: 'fraction', statusWord: 'inline' }
    expect((await send('PUT', '/api/appearance', appearance)).status).toBe(204)
    expect(store.read().appearance).toEqual(appearance)
  })

  it('refuses an unknown palette, tab style, card layout or state word place, and leaves the saved appearance alone', async () => {
    const { store, send } = setup()
    const saved = { palette: 'green', indicator: 'pill', cardLayout: 'row', statusWord: 'icon' }
    await send('PUT', '/api/appearance', saved)
    for (const bad of [{ palette: 'purple' }, { indicator: 'underline' }, { cardLayout: 'grid' }, { statusWord: 'tooltip' }]) {
      expect((await send('PUT', '/api/appearance', { ...saved, ...bad })).status).toBe(400)
    }
    expect(store.read().appearance).toEqual(saved)
  })
})

describe('the record screen of one card', () => {
  it('keeps the order it is given, the plugins it leaves out, and the questions it asks', async () => {
    const { store, send } = setup()
    const sheet = { order: ['tags', 'choice:心情', 'time', 'note'], hidden: ['attachments' as const] }
    expect((await send('PUT', '/api/cards/practice/sheet', { sheet, facts: ['心情'] })).status).toBe(204)
    expect(store.read().cards.find((k) => k.id === 'practice')).toMatchObject({ sheet, facts: ['心情'] })
    expect((await send('PUT', '/api/cards/practice/sheet', { sheet: {}, facts: [] })).status).toBe(204)
    expect(store.read().cards.find((k) => k.id === 'practice')?.sheet).toEqual({})
  })

  it('refuses an unknown plugin, a plugin placed twice, hiding the time or the tags, an unknown question, and an unknown card', async () => {
    const { store, send } = setup()
    const saved = { order: ['time', 'tags'], hidden: ['note' as const] }
    await send('PUT', '/api/cards/practice/sheet', { sheet: saved, facts: [] })
    const refused = [
      { sheet: { order: ['time', 'weather'] }, facts: [] },
      { sheet: { order: ['time', 'time'] }, facts: [] },
      { sheet: { hidden: ['time'] }, facts: [] },
      { sheet: { hidden: ['tags'] }, facts: [] },
      { sheet: { hidden: ['note', 'note'] }, facts: [] },
    ]
    for (const body of refused) expect((await send('PUT', '/api/cards/practice/sheet', body)).status).toBe(400)
    expect((await send('PUT', '/api/cards/practice/sheet', { sheet: {}, facts: ['無此題'] })).status).toBe(422)
    expect((await send('PUT', '/api/cards/nowhere/sheet', { sheet: {}, facts: [] })).status).toBe(404)
    expect(store.read().cards.find((k) => k.id === 'practice')?.sheet).toEqual(saved)
  })
})

describe('the timer', () => {
  it('runs one at a time with the tags picked before it, moves its start back, and records how long it ran on the record itself', async () => {
    const { db, send } = setup()
    const now = Math.floor(Date.now() / 1000)
    expect(await (await send('GET', '/api/timer')).json()).toEqual({ running: null })
    expect((await send('POST', '/api/timer', { cardId: 'skincare', tags: ['化妝水', '護膚', '防曬'] })).status).toBe(201)
    expect((await send('POST', '/api/timer', { cardId: 'skincare', tags: [] })).status).toBe(409)
    expect((await send('PUT', '/api/timer', { startedAt: now - 1200 })).status).toBe(204)
    expect(await (await send('GET', '/api/timer')).json()).toEqual({ running: { cardId: 'skincare', tags: ['化妝水', '防曬'], startedAt: now - 1200 } })
    expect((await send('POST', '/api/timer/stop', { seconds: 1200, endedAt: now - 1300 })).status).toBe(400)
    expect((await send('POST', '/api/timer/stop', { seconds: 1200, endedAt: now })).status).toBe(201)
    expect(allEvents(db)).toMatchObject([{ cardId: 'skincare', tags: ['護膚', '化妝水', '防曬'], values: [], duration: 1200 }])
    expect((await (await send('GET', '/api/timer')).json()).running).toBeNull()
  })

  it('times a card with no tag picked, keeps the duration through an edit that leaves it out, and drops it on null', async () => {
    const { db, send } = setup()
    const now = Math.floor(Date.now() / 1000)
    await send('POST', '/api/timer', { cardId: 'skincare', tags: [], startedAt: now - 600 })
    await send('POST', '/api/timer/stop', { seconds: 600, endedAt: now })
    const [event] = allEvents(db)
    expect(event).toMatchObject({ tags: ['護膚'], duration: 600 })
    const body = { note: 'x', tags: [], eventAt: event!.eventAt }
    expect((await send('PUT', `/api/events/${event!.id}`, body)).status).toBe(204)
    expect(allEvents(db)[0]).toMatchObject({ note: 'x', duration: 600 })
    expect((await send('PUT', `/api/events/${event!.id}`, { ...body, duration: 900 })).status).toBe(204)
    expect(allEvents(db)[0]?.duration).toBe(900)
    expect((await send('PUT', `/api/events/${event!.id}`, { ...body, duration: null })).status).toBe(204)
    expect(allEvents(db)[0]?.duration).toBeNull()
  })

  it('refuses an unknown card and a start after now, stops or moves nothing that is not running, and goes with a deleted card', async () => {
    const { db, send } = setup()
    const now = Math.floor(Date.now() / 1000)
    expect((await send('POST', '/api/timer', { cardId: 'nowhere', tags: [] })).status).toBe(404)
    expect((await send('POST', '/api/timer', { cardId: 'skincare', tags: [], startedAt: now + 600 })).status).toBe(400)
    expect((await send('PUT', '/api/timer', { startedAt: now })).status).toBe(404)
    expect((await send('DELETE', '/api/timer')).status).toBe(404)
    expect((await send('POST', '/api/timer/stop', { seconds: 60, endedAt: now })).status).toBe(404)
    expect((await send('POST', '/api/timer', { cardId: 'sunscreen', tags: ['防曬'], startedAt: now - 60 })).status).toBe(201)
    await send('DELETE', '/api/cards/sunscreen')
    expect((await (await send('GET', '/api/timer')).json()).running).toBeNull()
    expect(allEvents(db)).toEqual([])
  })

  it('keeps the cards the timer leaves out, refuses an unknown one, and forgets a deleted card', async () => {
    const { store, send } = setup()
    expect(store.read().timer.hiddenCards).toEqual([])
    expect((await send('PUT', '/api/timer/cards', { hidden: ['weight', 'sunscreen', 'weight'] })).status).toBe(204)
    expect((await send('PUT', '/api/timer/cards', { hidden: ['weight', 'nowhere'] })).status).toBe(404)
    expect(store.read().timer.hiddenCards).toEqual(['weight', 'sunscreen'])
    await send('DELETE', '/api/cards/sunscreen')
    expect(store.read().timer.hiddenCards).toEqual(['weight'])
  })
})
