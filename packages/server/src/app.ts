import { zValidator } from '@hono/zod-validator'
import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { z } from 'zod'
import { AttachmentFiles, findAttachment, MAX_ATTACHMENT_BYTES, MAX_THUMB_BYTES, saveUpload, sendFile, thumbType, unknownAttachments } from './attachments.ts'
import { createCheckin, deleteCheckin, findEvent, pickedTags, updateCheckin } from './checkin.ts'
import {
  appearanceSchema,
  layoutSchema,
  mcpSchema,
  productivitySchema,
  rootUnits,
  rulesSchema,
  sheetSchema,
  stripSchema,
  tagGroupsSchema,
  unitSchema,
  type Config,
  type ConfigStore,
} from './config.ts'
import { clearTimer, moveTimerStart, readTimer, startTimer } from './timer.ts'
import { PURE_CARD } from './pure.ts'
import { buildDashboard } from './dashboard.ts'
import type { DB } from './db.ts'
import { dayCounts, listConflicts, listEvents, listMedia, searchEvents, type EventValue } from './events.ts'
import { cardInputs, readChoices, readValues, type ValueInput } from './facts.ts'
import { buildDay, dayWindows, defaultProductivity, denominators, forgetDenominators, PRODUCTIVITY_CARD, setDenominator, settingsOf } from './productivity.ts'
import { cardCalendar, reportCounts } from './review.ts'
import { analyzeSleep } from './sleep-analysis.ts'
import { blocksOf, sleepEvents, SLEEP_CARD, WAKE_CARD } from './sleep.ts'
import { allTags, cardTags, rootTags } from './tags.ts'
import { mcpFetch } from './mcp.ts'

type Env = { Variables: { db: DB; store: ConfigStore; files: AttachmentFiles } }

const rangeQuery = z
  .object({
    from: z.coerce.number().int(),
    to: z.coerce.number().int(),
  })
  .refine((q) => q.from < q.to, { message: 'from must be before to' })

const dashboardQuery = z.object({ at: z.coerce.number().int().optional() })

const searchQuery = z.object({
  q: z.string().trim().min(1),
  limit: z.coerce.number().int().min(1).max(200).default(50),
  /** The `next` of the page before: `eventAt:id`. */
  after: z
    .string()
    .regex(/^-?\d+:\d+$/)
    .transform((s) => {
      const [eventAt, id] = s.split(':').map(Number)
      return { eventAt: eventAt!, id: id! }
    })
    .optional(),
})

const sleepAnalysisQuery = z.object({
  days: z.coerce.number().int().min(30).max(730).default(365),
  at: z.coerce.number().int().optional(),
})

/** The day `at` falls in, by the productivity card's own day; `except` leaves out the event being edited. */
const productivityDayQuery = z.object({ at: z.coerce.number().int().optional(), except: z.coerce.number().int().optional() })

const productivityDayBody = z.object({ at: z.number().int().optional(), denom: z.number().int().min(1).max(999) })

/** Name, emoji and the unit its cells are kept in come in the reader's language. */
const newProductivityBody = z.object({
  name: z.string().trim().min(1),
  emoji: z.string().trim().min(1),
  unit: z.string().trim().min(1),
})

/** A number on one of the record's tags, or on the record itself when no tag is named. */
const valueBody = z.object({ tag: z.string().optional(), value: z.number(), unit: z.string() })

// A backdated checkin keeps created_at at submit time and moves event_at by a non-positive offset.
const checkinBody = z.object({
  cardId: z.string(),
  note: z.string(),
  tags: z.array(z.string()),
  timeOffset: z.number().int().max(0).optional(),
  values: z.array(valueBody).default([]),
  /** The answers to the card's single-choice questions. */
  facts: z.record(z.string(), z.string()).default({}),
  /** Uploaded attachment ids, in the order shown. */
  attachments: z.array(z.string()).default([]),
})

// An edited event keeps its created_at; the new time can be anywhere up to now.
const eventBody = z.object({
  note: z.string(),
  tags: z.array(z.string()),
  eventAt: z.number().int(),
  values: z.array(valueBody).default([]),
  facts: z.record(z.string(), z.string()).default({}),
  /** The event's attachments after the edit, in order; ones left out are deleted. */
  attachments: z.array(z.string()).default([]),
  /** How long it lasted in seconds, null to drop it; left out, the record keeps what it had. */
  duration: z.number().int().min(0).nullable().optional(),
})

const uploadForm = z.object({
  file: z.instanceof(File).refine((f) => f.size <= MAX_ATTACHMENT_BYTES, { message: 'file too large' }),
  thumb: z
    .instanceof(File)
    .refine((f) => f.type.startsWith('image/') && f.size <= MAX_THUMB_BYTES, { message: 'thumbnail must be a small image' })
    .optional(),
  width: z.coerce.number().int().positive().optional(),
  height: z.coerce.number().int().positive().optional(),
})

const eventParam = z.object({ id: z.coerce.number().int() })

const tagGroupsBody = z.object({ groups: tagGroupsSchema })

/** A unit as someone names and keeps it. */
const unitBody = z.object({ name: z.string().trim().min(1), unit: unitSchema })
/** The unit a tag carries its number in from now on; null makes it carry none. */
const tagUnitBody = z.object({ unit: z.string().nullable() })

/** A card whose rules measure a unit none of its own tags carries any more. */
function strandedMeasure(config: Config): string | undefined {
  return config.cards.find((k) => {
    const m = k.rules.back?.measure
    return m !== undefined && 'unit' in m && !rootUnits(config, k.root).includes(m.unit)
  })?.id
}

/** A card from a chosen root and the tags it starts with picked; `copyOf` names a card with that root whose hidden tags, choices and rules it takes. */
const newCardBody = z.object({
  name: z.string().trim().min(1),
  emoji: z.string().trim().min(1),
  root: z.string().trim().min(1),
  defaultTags: z.array(z.string()),
  copyOf: z.string().optional(),
  side: z.literal('todo').optional(),
  find: rulesSchema.shape.find.optional(),
})

const cardIdentityBody = z.object({ name: z.string().trim().min(1), emoji: z.string().trim().min(1) })

const tagSettingsBody = z.object({ hiddenTags: z.array(z.string()), defaultTags: z.array(z.string()) })

const timerStartBody = z.object({ cardId: z.string(), tags: z.array(z.string()), startedAt: z.number().int().optional() })
const timerMoveBody = z.object({ startedAt: z.number().int() })
const timerStopBody = z.object({ seconds: z.number().int().min(0), endedAt: z.number().int() })
const timerCardsBody = z.object({ hidden: z.array(z.string()) })
/** How a card arranges its record screen, with the questions it asks on it. */
const sheetBody = z.object({ sheet: sheetSchema, facts: z.array(z.string()) })

const tagNoteBody = z.object({ note: z.string() })

type Write =
  | { ok: true; root: string | null; tags: string[]; values: EventValue[]; facts: Record<string, string> }
  | { ok: false; status: 400 | 404 | 422; error: string }

/** What a checkin through this card writes; a quick note belongs to no card, so it has no root and takes no numbers. */
function resolveWrite(config: Config, cardId: string, tags: string[], values: ValueInput[], facts: Record<string, string>): Write {
  if (cardId === PURE_CARD) {
    if (Object.keys(facts).length > 0) return { ok: false, status: 400, error: 'a quick note answers no choices' }
    if (values.length > 0) return { ok: false, status: 400, error: 'a quick note takes no values' }
    return { ok: true, root: null, tags: pickedTags(tags), values: [], facts: {} }
  }
  const card = config.cards.find((k) => k.id === cardId)
  if (!card) return { ok: false, status: 404, error: `unknown card ${cardId}` }
  // The root is on the record itself, so it never takes up room among the tags someone picked.
  const picked = pickedTags(tags).filter((tag) => tag !== card.root)
  const read = readValues(config, card, picked, values)
  if (!read.ok) return read
  const choices = readChoices(config, card, facts)
  if (!choices.ok) return choices
  return { ok: true, root: card.root, tags: picked, values: read.values, facts: choices.facts }
}

const api = new Hono<Env>()
  .basePath('/api')
  .get('/events', zValidator('query', rangeQuery), (c) => {
    const { from, to } = c.req.valid('query')
    return c.json(listEvents(c.var.db, from, to))
  })
  .get('/search', zValidator('query', searchQuery), (c) => {
    const { q, limit, after } = c.req.valid('query')
    return c.json(searchEvents(c.var.db, q, limit, after ?? null))
  })
  .get('/media', (c) => c.json(listMedia(c.var.db)))
  .get('/days', (c) => c.json(dayCounts(c.var.db)))
  .get('/conflicts', (c) => c.json(listConflicts(c.var.db)))
  .get('/dashboard', zValidator('query', dashboardQuery), (c) => {
    const now = c.req.valid('query').at ?? Math.floor(Date.now() / 1000)
    return c.json(buildDashboard(c.var.store.read(), listEvents(c.var.db, 0, now + 1), now, denominators(c.var.db, PRODUCTIVITY_CARD)))
  })
  .post('/productivity', zValidator('json', newProductivityBody), (c) => {
    const { name, emoji, unit } = c.req.valid('json')
    if (c.var.store.read().cards.some((k) => k.id === PRODUCTIVITY_CARD)) return c.json({ error: 'there is a productivity card already' }, 409)
    c.var.store.update((raw) => {
      raw.cards.push({
        id: PRODUCTIVITY_CARD,
        name,
        root: name,
        emoji,
        rules: { find: { match: 'all', blocks: [] }, now: {}, back: { span: 'day', measure: { kind: 'total', unit }, want: { kind: 'off' } } },
        productivity: defaultProductivity,
      })
      raw.units = { [unit]: { decimals: 0, step: 1 }, ...(raw.units as object | undefined) }
      raw.tagUnits = { ...(raw.tagUnits as object | undefined), [name]: { unit } }
    })
    return c.json({ id: PRODUCTIVITY_CARD }, 201)
  })
  .get('/productivity/day', zValidator('query', productivityDayQuery), (c) => {
    const config = c.var.store.read()
    const card = config.cards.find((k) => k.id === PRODUCTIVITY_CARD)
    if (!card) return c.json({ error: 'no productivity card' }, 404)
    const now = Math.floor(Date.now() / 1000)
    const { at = now, except } = c.req.valid('query')
    const events = listEvents(c.var.db, 0, Math.max(at, now) + 1)
    const window = dayWindows(settingsOf(card).dayCut, events, at, 1)[0]!
    return c.json(buildDay(config, card, events, window, denominators(c.var.db, card.id), except))
  })
  .put('/productivity/day', zValidator('json', productivityDayBody), (c) => {
    const card = c.var.store.read().cards.find((k) => k.id === PRODUCTIVITY_CARD)
    if (!card) return c.json({ error: 'no productivity card' }, 404)
    const now = Math.floor(Date.now() / 1000)
    const { at = now, denom } = c.req.valid('json')
    const window = dayWindows(settingsOf(card).dayCut, listEvents(c.var.db, 0, Math.max(at, now) + 1), at, 1)[0]!
    setDenominator(c.var.db, card, window.key, denom)
    return c.body(null, 204)
  })
  .put('/cards/:cardId/productivity', zValidator('json', productivitySchema), (c) => {
    if (c.req.param('cardId') !== PRODUCTIVITY_CARD || !c.var.store.read().cards.some((k) => k.id === PRODUCTIVITY_CARD)) {
      return c.json({ error: 'not a productivity card' }, 404)
    }
    const productivity = c.req.valid('json')
    c.var.store.update((raw) => {
      raw.cards.find((k) => k.id === PRODUCTIVITY_CARD)!.productivity = productivity
    })
    return c.body(null, 204)
  })
  .get('/sleep/analysis', zValidator('query', sleepAnalysisQuery), (c) => {
    const { days, at } = c.req.valid('query')
    const now = at ?? Math.floor(Date.now() / 1000)
    const events = listEvents(c.var.db, now - days * 86400, now + 1)
    return c.json(analyzeSleep(blocksOf(sleepEvents(events, now)), now))
  })
  .post('/checkin', zValidator('json', checkinBody), (c) => {
    const { cardId, note, tags, timeOffset = 0, values, facts, attachments } = c.req.valid('json')
    const write = resolveWrite(c.var.store.read(), cardId, tags, values, facts)
    if (!write.ok) return c.json({ error: write.error }, write.status)
    const unknown = unknownAttachments(c.var.db, attachments, null)
    if (unknown.length) return c.json({ error: `unknown attachments ${unknown.join(', ')}` }, 400)
    const trimmed = note.trim()
    const now = Math.floor(Date.now() / 1000)
    const id = createCheckin(c.var.db, c.var.files, cardId, {
      note: trimmed === '' ? null : trimmed,
      root: write.root,
      tags: write.tags,
      values: write.values,
      facts: write.facts,
      duration: null,
      now,
      timeOffset,
      attachments,
    })
    return c.json({ id }, 201)
  })
  .put('/events/:id', zValidator('param', eventParam), zValidator('json', eventBody), (c) => {
    const { id } = c.req.valid('param')
    const { note, tags, eventAt, values, facts, attachments, duration } = c.req.valid('json')
    const stored = findEvent(c.var.db, id)
    if (!stored) return c.json({ error: `unknown event ${id}` }, 404)
    if (eventAt > Math.floor(Date.now() / 1000)) return c.json({ error: 'eventAt is in the future' }, 400)
    const write = resolveWrite(c.var.store.read(), stored.cardId, tags, values, facts)
    if (!write.ok) return c.json({ error: write.error }, write.status)
    const unknown = unknownAttachments(c.var.db, attachments, id)
    if (unknown.length) return c.json({ error: `unknown attachments ${unknown.join(', ')}` }, 400)
    const trimmed = note.trim()
    updateCheckin(c.var.db, c.var.files, id, {
      note: trimmed === '' ? null : trimmed,
      root: write.root,
      tags: write.tags,
      values: write.values,
      facts: write.facts,
      duration: duration === undefined ? stored.duration : duration,
      timeOffset: eventAt - stored.createdAt,
      attachments,
    })
    return c.body(null, 204)
  })
  .delete('/events/:id', zValidator('param', eventParam), (c) => {
    if (!deleteCheckin(c.var.db, c.var.files, c.req.valid('param').id)) return c.json({ error: 'unknown event' }, 404)
    return c.body(null, 204)
  })
  .post(
    '/attachments',
    bodyLimit({ maxSize: MAX_ATTACHMENT_BYTES + MAX_THUMB_BYTES + 64 * 1024, onError: (c) => c.json({ error: 'file too large' }, 413) }),
    zValidator('form', uploadForm),
    async (c) => {
      const { file, thumb, width, height } = c.req.valid('form')
      const attachment = saveUpload(c.var.db, c.var.files, {
        name: file.name,
        type: file.type,
        bytes: new Uint8Array(await file.arrayBuffer()),
        ...(thumb ? { thumb: new Uint8Array(await thumb.arrayBuffer()) } : {}),
        ...(width && height ? { width, height } : {}),
        now: Math.floor(Date.now() / 1000),
      })
      return c.json(attachment, 201)
    },
  )
  .get('/attachments/:id', (c) => {
    const attachment = findAttachment(c.var.db, c.req.param('id'))
    if (!attachment) return c.json({ error: 'unknown attachment' }, 404)
    return sendFile(c, c.var.files.file(attachment.id), attachment.type, attachment.name)
  })
  .get('/attachments/:id/thumb', (c) => {
    const attachment = findAttachment(c.var.db, c.req.param('id'))
    if (!attachment?.thumb) return c.json({ error: 'no thumbnail' }, 404)
    const path = c.var.files.thumb(attachment.id)
    return sendFile(c, path, thumbType(path))
  })
  .get('/pure', (c) => {
    const config = c.var.store.read()
    const roots = [...new Map(config.cards.map((k) => [k.root, config.tagGroups[k.root]?.emoji || k.emoji])).entries()]
    return c.json({ roots: roots.map(([tag, emoji]) => ({ tag, emoji })), tags: allTags(c.var.db) })
  })
  .get('/roots/:tag/tags', (c) => c.json(rootTags(c.var.db, c.var.store.read(), c.req.param('tag'))))
  .get('/config', (c) => c.json(c.var.store.read()))
  .get('/cards/:cardId/tags', (c) => {
    const config = c.var.store.read()
    const card = config.cards.find((k) => k.id === c.req.param('cardId'))
    if (!card) return c.json({ error: 'unknown card' }, 404)
    return c.json(cardTags(c.var.db, config, card))
  })
  .get('/cards/:cardId/inputs', (c) => {
    const config = c.var.store.read()
    const card = config.cards.find((k) => k.id === c.req.param('cardId'))
    if (!card) return c.json({ error: 'unknown card' }, 404)
    return c.json(cardInputs(c.var.db, config, card))
  })
  .get('/cards/:cardId/calendar', (c) => {
    const config = c.var.store.read()
    const card = config.cards.find((k) => k.id === c.req.param('cardId'))
    if (!card) return c.json({ error: 'unknown card' }, 404)
    const now = Math.floor(Date.now() / 1000)
    return c.json(cardCalendar(config, card, listEvents(c.var.db, 0, now + 1), now, denominators(c.var.db, card.id)))
  })
  .get('/cards/:cardId/events', zValidator('query', rangeQuery), (c) => {
    const config = c.var.store.read()
    const card = config.cards.find((k) => k.id === c.req.param('cardId'))
    if (!card) return c.json({ error: 'unknown card' }, 404)
    const { from, to } = c.req.valid('query')
    return c.json(listEvents(c.var.db, from, to).filter((e) => reportCounts(card, e)))
  })
  .get('/cards', (c) =>
    c.json(
      c.var.store
        .read()
        .cards.map((k) => ({
          id: k.id,
          name: k.name,
          emoji: k.emoji,
          root: k.root,
          defaultTags: k.defaultTags ?? [],
          builtin: k.id === SLEEP_CARD || k.id === WAKE_CARD,
          todo: k.side === 'todo',
        })),
    ),
  )
  .post('/cards', zValidator('json', newCardBody), (c) => {
    const { name, emoji, root, defaultTags, copyOf, side, find } = c.req.valid('json')
    const config = c.var.store.read()
    const source = copyOf === undefined ? undefined : config.cards.find((k) => k.id === copyOf)
    if (copyOf !== undefined && !source) return c.json({ error: `unknown card ${copyOf}` }, 404)
    if (source && source.root !== root) return c.json({ error: 'a copy keeps the root of the card it copies' }, 400)
    if (!source && config.tagUnits[root] && !config.cards.some((k) => k.root === root)) return c.json({ error: `${root} carries a number, so no card locks it` }, 400)
    const taken = new Set([PURE_CARD, ...config.cards.map((k) => k.id)])
    const base = `card-${Date.now().toString(36)}`
    let id = base
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
    const defaults = pickedTags(defaultTags).filter((t) => t !== root)
    c.var.store.update((raw) => {
      raw.cards.push({
        id,
        name,
        root,
        emoji,
        ...(defaults.length ? { defaultTags: defaults } : {}),
        ...(side ? { side } : {}),
        ...(source?.hiddenTags?.length ? { hiddenTags: source.hiddenTags } : {}),
        ...(source?.facts ? { facts: source.facts } : {}),
        rules: source ? structuredClone(source.rules) : { find: find ?? { match: 'all', blocks: [] }, now: {}, back: null },
      })
    })
    return c.json({ id }, 201)
  })
  .put('/cards/:cardId', zValidator('json', cardIdentityBody), (c) => {
    const cardId = c.req.param('cardId')
    const { name, emoji } = c.req.valid('json')
    if (!c.var.store.read().cards.some((k) => k.id === cardId)) return c.json({ error: 'unknown card' }, 404)
    c.var.store.update((raw) => {
      Object.assign(raw.cards.find((k) => k.id === cardId)!, { name, emoji })
    })
    return c.body(null, 204)
  })
  .delete('/cards/:cardId', (c) => {
    const cardId = c.req.param('cardId')
    if (cardId === SLEEP_CARD || cardId === WAKE_CARD) return c.json({ error: 'the sleep cards stay' }, 400)
    const config = c.var.store.read()
    if (!config.cards.some((k) => k.id === cardId)) return c.json({ error: 'unknown card' }, 404)
    const { [cardId]: pinned, ...pins } = config.layout.pins
    const moved = c.var.db.transaction(() => {
      const changes = c.var.db.prepare('UPDATE events SET card_id = ? WHERE card_id = ?').run(PURE_CARD, cardId).changes
      if (cardId === PRODUCTIVITY_CARD) forgetDenominators(c.var.db, cardId)
      clearTimer(c.var.db, cardId)
      c.var.store.update((raw) => {
        raw.cards = raw.cards.filter((k) => k.id !== cardId)
        if (pinned) raw.layout = { ...config.layout, pins }
        if (config.timer.hiddenCards.includes(cardId)) raw.timer = { ...config.timer, hiddenCards: config.timer.hiddenCards.filter((id) => id !== cardId) }
      })
      return changes
    })()
    return c.json({ moved })
  })
  .get('/cards/:cardId/rules', (c) => {
    const config = c.var.store.read()
    const card = config.cards.find((k) => k.id === c.req.param('cardId'))
    if (!card) return c.json({ error: 'unknown card' }, 404)
    const root = card.root
    const tags = cardTags(c.var.db, config, card)
    const units = rootUnits(config, root).map((unit) => ({ unit, decimals: config.units[unit]!.decimals }))
    const now = Math.floor(Date.now() / 1000)
    return c.json({
      card: { id: card.id, name: card.name, emoji: card.emoji, root },
      root,
      rules: card.rules,
      units,
      tags: { groups: tags.groups.map((g) => ({ name: g.name, color: g.color, tags: g.tags.map((t) => t.label) })), ungrouped: tags.ungrouped },
      events: listEvents(c.var.db, 0, now + 1).filter((e) => e.tags.includes(root)),
      now,
      productivity: card.id === PRODUCTIVITY_CARD ? settingsOf(card) : null,
    })
  })
  .put('/cards/:cardId/rules', zValidator('json', rulesSchema), (c) => {
    const cardId = c.req.param('cardId')
    const rules = c.req.valid('json')
    const config = c.var.store.read()
    const card = config.cards.find((k) => k.id === cardId)
    if (!card) return c.json({ error: 'unknown card' }, 404)
    const measure = rules.back?.measure
    if (measure && 'unit' in measure && !rootUnits(config, card.root).includes(measure.unit)) {
      return c.json({ error: `no tag under card ${cardId}'s root carries ${measure.unit}` }, 422)
    }
    c.var.store.update((raw) => {
      raw.cards.find((k) => k.id === cardId)!.rules = rules
    })
    return c.body(null, 204)
  })
  .put('/cards/:cardId/tag-settings', zValidator('json', tagSettingsBody), (c) => {
    const cardId = c.req.param('cardId')
    const { hiddenTags, defaultTags } = c.req.valid('json')
    if (!c.var.store.read().cards.some((k) => k.id === cardId)) return c.json({ error: 'unknown card' }, 404)
    c.var.store.update((raw) => {
      const card = raw.cards.find((k) => k.id === cardId)!
      card.hiddenTags = hiddenTags
      card.defaultTags = defaultTags
    })
    return c.body(null, 204)
  })
  .put('/cards/:cardId/sheet', zValidator('json', sheetBody), (c) => {
    const cardId = c.req.param('cardId')
    const { sheet, facts } = c.req.valid('json')
    const config = c.var.store.read()
    if (!config.cards.some((k) => k.id === cardId)) return c.json({ error: 'unknown card' }, 404)
    const unknown = facts.find((key) => !(key in config.factInputs))
    if (unknown !== undefined) return c.json({ error: `unknown question ${unknown}` }, 422)
    c.var.store.update((raw) => {
      const card = raw.cards.find((k) => k.id === cardId)!
      card.facts = facts
      card.sheet = sheet
    })
    return c.body(null, 204)
  })
  .put('/tag-notes/:tag', zValidator('json', tagNoteBody), (c) => {
    const tag = c.req.param('tag')
    const note = c.req.valid('json').note.trim()
    const notes = { ...c.var.store.read().tagNotes }
    if (note === '') delete notes[tag]
    else notes[tag] = note
    c.var.store.update((raw) => {
      raw.tagNotes = notes
    })
    return c.body(null, 204)
  })
  .put('/tag-groups/:root', zValidator('json', tagGroupsBody), (c) => {
    const root = c.req.param('root')
    const { groups } = c.req.valid('json')
    const config = c.var.store.read()
    if (!config.cards.some((k) => k.root === root)) return c.json({ error: 'no card uses this root' }, 404)
    // Moving a tag out of a card's groups takes its unit away from that card's rules.
    const stranded = strandedMeasure({ ...config, tagGroups: { ...config.tagGroups, [root]: { ...config.tagGroups[root], groups } } })
    if (stranded) return c.json({ error: `card ${stranded} still measures a unit these groups drop`, card: stranded }, 422)
    c.var.store.update((raw) => {
      raw.tagGroups ??= {}
      raw.tagGroups[root] = { ...raw.tagGroups[root], groups }
    })
    return c.body(null, 204)
  })
  .post('/units', zValidator('json', unitBody), (c) => {
    const { name, unit } = c.req.valid('json')
    if (name in c.var.store.read().units) return c.json({ error: `there is a unit ${name} already` }, 409)
    c.var.store.update((raw) => {
      raw.units = { ...(raw.units as object | undefined), [name]: unit }
    })
    return c.body(null, 201)
  })
  .put('/units/:name', zValidator('json', unitBody), (c) => {
    const from = c.req.param('name')
    const { name, unit } = c.req.valid('json')
    const config = c.var.store.read()
    if (!(from in config.units)) return c.json({ error: `there is no unit ${from}` }, 404)
    if (name !== from && name in config.units) return c.json({ error: `there is a unit ${name} already` }, 409)
    // A new name reaches every tag, rule and record that carries the unit.
    if (name !== from) c.var.store.renameUnit(from, name)
    c.var.store.update((raw) => {
      raw.units = { ...(raw.units as object | undefined), [name]: unit }
    })
    return c.body(null, 204)
  })
  .put('/tag-units/:tag', zValidator('json', tagUnitBody), (c) => {
    const tag = c.req.param('tag')
    const { unit } = c.req.valid('json')
    const config = c.var.store.read()
    if (unit !== null && !(unit in config.units)) return c.json({ error: `there is no unit ${unit}` }, 404)
    if (unit !== null && config.cards.some((k) => k.root === tag)) return c.json({ error: `${tag} is a card's own tag and carries no number` }, 400)
    const tagUnits = { ...config.tagUnits }
    if (unit === null) delete tagUnits[tag]
    // A tag moving to another unit leaves behind what it kept for the old one.
    else tagUnits[tag] = tagUnits[tag]?.unit === unit ? tagUnits[tag] : { unit }
    const stranded = strandedMeasure({ ...config, tagUnits })
    if (stranded) return c.json({ error: `card ${stranded} still measures the unit ${tag} carries`, card: stranded }, 422)
    c.var.store.update((raw) => {
      raw.tagUnits = tagUnits
    })
    return c.body(null, 204)
  })
  .put('/layout', zValidator('json', layoutSchema), (c) => {
    const layout = c.req.valid('json')
    c.var.store.update((raw) => {
      raw.layout = layout
    })
    return c.body(null, 204)
  })
  .put('/strip', zValidator('json', stripSchema), (c) => {
    const strip = c.req.valid('json')
    c.var.store.update((raw) => {
      raw.strip = strip
    })
    return c.body(null, 204)
  })
  .put('/mcp', zValidator('json', mcpSchema), (c) => {
    const mcp = c.req.valid('json')
    c.var.store.update((raw) => {
      raw.mcp = mcp
    })
    return c.body(null, 204)
  })
  .put('/appearance', zValidator('json', appearanceSchema), (c) => {
    const appearance = c.req.valid('json')
    c.var.store.update((raw) => {
      raw.appearance = appearance
    })
    return c.body(null, 204)
  })
  .get('/timer', (c) => c.json({ running: readTimer(c.var.db) }))
  .post('/timer', zValidator('json', timerStartBody), (c) => {
    const { cardId, startedAt } = c.req.valid('json')
    const card = c.var.store.read().cards.find((k) => k.id === cardId)
    if (!card) return c.json({ error: `unknown card ${cardId}` }, 404)
    const tags = pickedTags(c.req.valid('json').tags).filter((tag) => tag !== card.root)
    const now = Math.floor(Date.now() / 1000)
    const at = startedAt ?? now
    if (at > now) return c.json({ error: 'a timer starts no later than now' }, 400)
    if (!startTimer(c.var.db, { cardId, tags, startedAt: at })) return c.json({ error: 'a timer is running already' }, 409)
    return c.json({ startedAt: at }, 201)
  })
  .put('/timer', zValidator('json', timerMoveBody), (c) => {
    const { startedAt } = c.req.valid('json')
    if (startedAt > Math.floor(Date.now() / 1000)) return c.json({ error: 'a timer starts no later than now' }, 400)
    if (!moveTimerStart(c.var.db, startedAt)) return c.json({ error: 'no timer is running' }, 404)
    return c.body(null, 204)
  })
  .delete('/timer', (c) => (clearTimer(c.var.db) ? c.body(null, 204) : c.json({ error: 'no timer is running' }, 404)))
  .put('/timer/cards', zValidator('json', timerCardsBody), (c) => {
    const config = c.var.store.read()
    const hidden = [...new Set(c.req.valid('json').hidden)]
    const unknown = hidden.filter((id) => !config.cards.some((k) => k.id === id))
    if (unknown.length) return c.json({ error: `unknown cards ${unknown.join(', ')}` }, 404)
    c.var.store.update((raw) => {
      raw.timer = { ...config.timer, hiddenCards: hidden }
    })
    return c.body(null, 204)
  })
  .post('/timer/stop', zValidator('json', timerStopBody), (c) => {
    const { seconds, endedAt } = c.req.valid('json')
    const config = c.var.store.read()
    const timer = readTimer(c.var.db)
    if (!timer) return c.json({ error: 'no timer is running' }, 404)
    const now = Math.floor(Date.now() / 1000)
    if (endedAt < timer.startedAt || endedAt > now) return c.json({ error: 'a timer stops between its start and now' }, 400)
    const write = resolveWrite(config, timer.cardId, timer.tags, [], {})
    if (!write.ok) return c.json({ error: write.error }, write.status)
    const id = c.var.db.transaction(() => {
      const id = createCheckin(c.var.db, c.var.files, timer.cardId, {
        note: null,
        root: write.root,
        tags: write.tags,
        values: write.values,
        facts: write.facts,
        duration: seconds,
        now,
        timeOffset: endedAt - now,
        attachments: [],
      })
      clearTimer(c.var.db)
      return id
    })()
    return c.json({ id }, 201)
  })

export type AppType = typeof api

export function createApp(db: DB, store: ConfigStore, files: AttachmentFiles, { mcpToken }: { mcpToken?: string } = {}): Hono<Env> {
  const mcp = mcpFetch(db, store, mcpToken)
  return new Hono<Env>()
    .use(async (c, next) => {
      c.set('db', db)
      c.set('store', store)
      c.set('files', files)
      await next()
    })
    .all('/mcp', (c) => mcp(c.req.raw))
    .route('/', api)
}
