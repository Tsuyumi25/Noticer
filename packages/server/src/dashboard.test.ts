import { describe, expect, it } from 'vitest'
import { emptyConfig, type CardConfig, type Config, type NowRule } from './config.ts'
import { buildDashboard } from './dashboard.ts'
import { tagsOf, type EventRecord } from './events.ts'

const D = 86400
const NOW = new Date(2026, 5, 30, 12).getTime() / 1000
let nextId = 1
const ev = (daysAgo: number, tag: string): EventRecord => ({
  id: nextId++,
  cardId: 'x',
  eventAt: NOW - daysAgo * D,
  timeOffset: 0,
  note: null,
  root: '家事',
  tags: tagsOf({ root: '家事', tags: [tag] }),
  values: [],
  duration: null,
  facts: {},
  attachments: [],
  versions: [],
})
const card = (id: string, now: NowRule, side?: 'todo'): CardConfig => ({
  id,
  name: id,
  emoji: '🧺',
  root: '家事',
  rules: { find: { match: 'all', blocks: [{ ops: ['any'], layers: [[{ kind: 'tag', op: 'has', tags: [id] }]] }] }, now, back: null },
  ...(side ? { side } : {}),
})
const late = (warnDays: number, dangerDays: number): NowRule => ({ late: { warn: warnDays * D, danger: dangerDays * D } })

describe('the TODO side', () => {
  const config: Config = {
    ...emptyConfig,
    cards: [
      card('擦鞋', late(3, 5)),
      card('洗窗簾', late(30, 40), 'todo'),
      card('換濾心', late(30, 40), 'todo'),
      card('磨刀', late(20, 30), 'todo'),
      card('除霉', late(10, 20), 'todo'),
      card('剪指甲', { soon: 7 * D }, 'todo'),
      card('澆花', {}, 'todo'),
      card('擦窗', {}, 'todo'),
      card('掃落葉', {}, 'todo'),
    ],
  }
  const events = [ev(1, '擦鞋'), ev(8, '洗窗簾'), ev(50, '換濾心'), ev(25, '磨刀'), ev(2, '剪指甲'), ev(3, '澆花'), ev(9, '擦窗')]
  const board = buildDashboard(config, events, NOW)

  it('keeps its items off the cards side', () => {
    expect([...board.urgent, ...board.others].map((c) => c.id)).toEqual(['擦鞋'])
  })

  it('lists red, then yellow, then never recorded, then whatever keeps no time with the longest untouched first', () => {
    expect(board.todo.listed.map((c) => c.id)).toEqual(['換濾心', '磨刀', '除霉', '掃落葉', '擦窗', '澆花'])
  })

  it('hides what was just done until its first threshold passes', () => {
    expect(board.todo.resting.map((c) => c.id).sort()).toEqual(['剪指甲', '洗窗簾'])
  })

  it('counts red, yellow and never recorded, but not what keeps no time', () => {
    expect(board.todo.due).toBe(3)
  })
})
