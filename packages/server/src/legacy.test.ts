import { describe, expect, it } from 'vitest'
import type { BackupRecord } from './backup.ts'
import { configSchema } from './config.ts'
import { convertLegacyConfig, convertLegacyValues, legacyValues } from './legacy.ts'

const D = 86400
const ms = (seconds: number) => seconds * 1000

const legacy = {
  cards: [
    { id: 'coffee', tag: '喝咖啡', emoji: '☕', trackerId: 'coffee', memo: 'kept' },
    { id: 'sunscreen', tag: '防曬', bucket: '護膚', emoji: '🌞', trackerId: 'sunscreen' },
    { id: 'skincare', tag: '護膚', emoji: '🧴', trackerId: 'skincare' },
    { id: 'ironing', tag: '燙衣', emoji: '👕', trackerId: 'ironing' },
    { id: 'sweet_coffee', tag: '加糖', bucket: '喝咖啡', emoji: '🍬', trackerId: 'sweet_coffee' },
    { id: 'weight', tag: '體重', emoji: '⚖️', trackerId: null, facts: ['weight_kg'] },
    { id: 'pure', tag: '隨手記', emoji: '📝', trackerId: null },
  ],
  trackersStatus: [
    { id: 'coffee', type: 'cooldown', source: { tag: '喝咖啡' }, stages: [{ atLeast: ms(3 * 3600), status: 'pending' }, { atLeast: ms(4 * 3600), status: 'good' }] },
    { id: 'sunscreen', type: 'deadline', source: [{ tag: '護膚', tags: ['防曬'] }, { tag: '護膚', tags: ['全套'] }], stages: [{ lessThan: ms(12 * 3600), status: 'good' }] },
    { id: 'skincare', type: 'deadline', source: { tag: '護膚', tags: ['化妝水', '面膜', '全套'] }, stages: [{ lessThan: ms(D), status: 'good' }, { lessThan: ms(1.5 * D), status: 'warning' }] },
    {
      id: 'ironing', type: 'deadline', source: { tag: '燙衣' },
      stages: [{ lessThan: ms(2 * D), status: 'good' }, { lessThan: ms(3 * D), status: 'pending' }, { lessThan: ms(5 * D), status: 'warning' }],
    },
    { id: 'sweet_coffee', type: 'cooldown', source: { tag: '喝咖啡', tags: ['加糖'] }, stages: [{ atLeast: ms(7 * D), status: 'good' }] },
    { id: 'orphan', type: 'deadline', source: { tag: '澆花' }, stages: [{ lessThan: 1, status: 'good' }] },
  ],
  trackersPeriodic: [
    {
      id: 'coffee', type: 'dailyCount', source: { tag: '喝咖啡', excludeTags: ['試喝', '不算'] },
      stages: [{ lessThan: 1, status: 'danger' }, { lessThan: 2, status: 'warning' }, { greaterThan: 4, status: 'danger' }, { greaterThan: 3, status: 'warning' }],
    },
    { id: 'skincare', type: 'dailyBinary', source: [{ tag: '護膚', allTags: ['化妝水', '面膜'] }, { tag: '護膚', tags: ['全套'] }] },
    { id: 'ironing', type: 'interval', source: { tag: '燙衣' }, stages: [{ greaterThan: 4, status: 'danger' }, { greaterThan: 2, status: 'warning' }] },
    { id: 'sweet_coffee', type: 'periodLimit', source: { tag: '喝咖啡', tags: ['加糖'] }, target: { limit: 1, period: ms(7 * D) } },
  ],
  tagGroups: {},
  factInputs: {},
}

describe('convertLegacyConfig', () => {
  const converted = convertLegacyValues(convertLegacyConfig(legacy), []).config
  const rules = (id: string) => configSchema.parse(converted).cards.find((c) => c.id === id)!.rules

  it('produces a valid config without trackers or the old quick-note card, and keeps fields it does not model', () => {
    expect(converted).not.toHaveProperty('trackersStatus')
    expect(converted.cards.map((c) => c.id)).not.toContain('pure')
    expect(converted.cards[0]).toMatchObject({ memo: 'kept' })
    expect(converted.cards[0]).not.toHaveProperty('trackerId')
  })

  it('names a card after its old tag and locks in its bucket as the root, the old tag starting picked', () => {
    const card = (id: string) => converted.cards.find((c) => c.id === id)
    expect(card('sunscreen')).toMatchObject({ name: '防曬', root: '護膚', defaultTags: ['防曬'] })
    expect(card('coffee')).toMatchObject({ name: '喝咖啡', root: '喝咖啡' })
    expect(card('coffee')).not.toHaveProperty('defaultTags')
    expect(card('coffee')).not.toHaveProperty('tag')
    expect(card('sunscreen')).not.toHaveProperty('bucket')
  })

  it('reads a cooldown as "too soon" until its first ready stage, and gives looking back its own find', () => {
    expect(rules('coffee')).toEqual({
      find: { match: 'all', blocks: [] },
      now: { soon: 4 * 3600 },
      back: {
        span: 'day', measure: { kind: 'times' }, want: { kind: 'between', lo: 2, hi: 3 },
        find: { match: 'all', blocks: [{ ops: ['any'], layers: [[{ kind: 'tag', op: 'not', tags: ['試喝', '不算'] }]] }] },
      },
    })
  })

  it('merges single-tag alternatives into one row and keeps richer ones as blocks joined by "any"', () => {
    expect(rules('sunscreen').find).toEqual({ match: 'all', blocks: [{ ops: ['any'], layers: [[{ kind: 'tag', op: 'has', tags: ['防曬', '全套'] }]] }] })
    expect(rules('skincare').back?.find).toEqual({
      match: 'any',
      blocks: [
        { ops: ['all'], layers: [[{ kind: 'tag', op: 'all', tags: ['化妝水', '面膜'] }]] },
        { ops: ['all'], layers: [[{ kind: 'tag', op: 'has', tags: ['全套'] }]] },
      ],
    })
  })

  it('takes the last two deadline stages as warn and danger, and warns one duration early before a lone one', () => {
    expect(rules('skincare').now).toEqual({ late: { warn: D, danger: 1.5 * D } })
    expect(rules('ironing').now).toEqual({ late: { warn: 3 * D, danger: 5 * D } })
    expect(rules('sunscreen').now).toEqual({ late: { warn: 8 * 3600, danger: 12 * 3600 } })
  })

  it('turns intervals, period limits and binaries into looking-back wants', () => {
    expect(rules('ironing').back).toMatchObject({ measure: { kind: 'since' }, want: { kind: 'atMost', n: 2, red: 4 } })
    expect(rules('sweet_coffee').back).toMatchObject({ span: 'week', want: { kind: 'atMost', n: 1 } })
    expect(rules('skincare').back).toMatchObject({ measure: { kind: 'times' }, want: { kind: 'atLeast', n: 1 } })
  })

  it('leaves a card without trackers unjudged', () => {
    expect(rules('weight')).toEqual({ find: { match: 'all', blocks: [] }, now: {}, back: null })
  })

  it('refuses a card whose tracker counts another root', () => {
    const bad = { ...legacy, cards: [{ id: 'x', tag: '洗車', emoji: '🚗', trackerId: 'orphan' }] }
    expect(() => convertLegacyConfig(bad)).toThrow(/not the card's root/)
  })
})

describe('convertLegacyValues', () => {
  const record = (id: number, card_id: string, tags: string[], facts: BackupRecord['facts'] = {}): BackupRecord => ({
    id, card_id, created_at: '2026-01-01T00:00:00Z', event_at: '2026-01-01T00:00:00Z', time_offset: 0, note: null, tags, facts,
  })
  const legacyConfig = {
    cards: [
      { id: 'practice', name: '練習', root: '練習', emoji: '🎹', facts: ['duration_min'], rules: { find: { match: 'all', blocks: [] }, now: {}, back: null } },
      { id: 'weight', name: '體重', root: '體重', emoji: '⚖️', facts: ['weight_kg'], rules: { find: { match: 'all', blocks: [] }, now: {}, back: null } },
      { id: 'water_plants', name: '澆花', root: '澆花', emoji: '🪴', defaultTags: ['350cc'], rules: { find: { match: 'all', blocks: [] }, now: {}, back: null } },
      { id: 'snacks', name: '甜點', root: '甜點', emoji: '🍪', rules: { find: { match: 'all', blocks: [] }, now: {}, back: null } },
    ],
    tagGroups: {
      練習: { groups: [{ name: '類型', color: '#000', tags: [{ label: '鋼琴', emoji: '' }, { label: '吉他', emoji: '' }] }] },
      澆花: { groups: [{ name: '量', color: '#000', tags: [{ label: '350cc', emoji: '' }, { label: '多肉', emoji: '' }] }] },
      甜點: { groups: [{ name: '點心', color: '#000', tags: [{ label: '糖果 x3', emoji: '🍭' }] }] },
    },
    factInputs: {},
  }
  const { config, records } = convertLegacyValues(legacyConfig, [
    record(1, 'practice', ['練習', '鋼琴'], { duration_min: { type: 'integer', value: 20 } }),
    record(2, 'practice', ['練習', '鋼琴', '吉他'], { duration_min: { type: 'integer', value: 30 } }),
    record(6, 'practice', ['練習'], { duration_min: { type: 'integer', value: 10 } }),
    record(3, 'weight', ['體重'], { weight_kg: { type: 'real', value: 53.5 } }),
    record(4, 'water_plants', ['澆花', '250cc', '多肉']),
    record(5, 'snacks', ['甜點', '糖果 x3']),
  ])

  it('puts a duration on the first other tag a record carries, and leaves it on the root only when there is none', () => {
    expect(records[0]).toMatchObject({ tags: ['練習', '鋼琴'], facts: { '鋼琴:分鐘': { type: 'integer', value: 20 } } })
    expect(records[1]!.facts).toEqual({ '鋼琴:分鐘': { type: 'integer', value: 30 } })
    expect(records[2]!.facts).toEqual({ '練習:分鐘': { type: 'integer', value: 10 } })
    expect(records[3]!.facts).toEqual({ '體重:kg': { type: 'real', value: 53.5 } })
  })

  it('turns 250cc tags into the root’s cc value and "x3" tags into a count on the bare tag', () => {
    expect(records[4]).toMatchObject({ tags: ['澆花', '多肉'], facts: { '澆花:cc': { type: 'integer', value: 250 } } })
    expect(records[5]).toMatchObject({ tags: ['甜點', '糖果'], facts: { '糖果:顆': { type: 'integer', value: 3 } } })
  })

  it('gives each tag that carried a number its unit, lends it to the rest of its group, and stays valid', () => {
    const parsed = configSchema.parse(config)
    expect(parsed.units).toEqual({ 分鐘: { decimals: 0, step: 1 }, kg: { decimals: 1, step: 0.1 }, cc: { decimals: 0, step: 1 }, 顆: { decimals: 0, step: 1 } })
    expect(parsed.tagUnits).toEqual({
      鋼琴: { unit: '分鐘' },
      吉他: { unit: '分鐘' },
      體重: { unit: 'kg', pad: 'weight' },
      澆花: { unit: 'cc', default: 350 },
      糖果: { unit: '顆' },
    })
    expect(parsed.tagGroups['澆花']).toMatchObject({ groups: [{ tags: [{ label: '多肉' }] }] })
    expect(parsed.tagGroups['甜點']?.groups[0]?.tags).toEqual([{ label: '糖果', emoji: '🍭' }])
    expect(parsed.cards.find((c) => c.id === 'water_plants')?.defaultTags).toEqual([])
    expect(parsed.cards.every((c) => c.facts === undefined)).toBe(true)
  })
})

describe('legacyValues', () => {
  it('keeps the tags a record carried, leaving out the root, and takes no number from a record without one', () => {
    expect(legacyValues('練習', ['練習', '鋼琴', '視奏'], {})).toEqual({ tags: ['鋼琴', '視奏'], values: [], facts: {} })
    expect(legacyValues('練習', ['練習'], {})).toEqual({ tags: [], values: [], facts: {} })
  })

  it('makes a number the root carried the record’s own, and leaves every other on its tag', () => {
    expect(legacyValues('體重', ['體重', '空腹'], { '體重:kg': 53.5 })).toEqual({
      tags: ['空腹'],
      values: [{ tag: null, value: 53.5, unit: 'kg' }],
      facts: {},
    })
    expect(legacyValues('練習', ['練習', '鋼琴', '吉他'], { '鋼琴:分鐘': 20, '吉他:分鐘': 10 })).toEqual({
      tags: ['鋼琴', '吉他'],
      values: [
        { tag: '鋼琴', value: 20, unit: '分鐘' },
        { tag: '吉他', value: 10, unit: '分鐘' },
      ],
      facts: {},
    })
  })

  it('reads the record’s own number first, adds a tag a number names, and keeps one number per owner', () => {
    expect(legacyValues('澆花', ['澆花', '陽台'], { '多肉:次': 2, '澆花:cc': 250, '多肉:桶': 1 })).toEqual({
      tags: ['陽台', '多肉'],
      values: [
        { tag: null, value: 250, unit: 'cc' },
        { tag: '多肉', value: 2, unit: '次' },
      ],
      facts: {},
    })
  })

  it('turns a value under no unit into an answer of its own, off the numbers', () => {
    expect(legacyValues('起床', ['起床'], { 心情: '🙂', '體重:kg': 53 })).toEqual({
      tags: ['體重'],
      values: [{ tag: '體重', value: 53, unit: 'kg' }],
      facts: { 心情: '🙂' },
    })
  })
})
