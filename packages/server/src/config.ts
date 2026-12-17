import { z } from 'zod'
import { PURE_CARD } from './pure.ts'

const statusSchema = z.enum(['good', 'pending', 'warning', 'danger'])

/** Minutes after local midnight; 1440 is the end of the day. */
const minuteOfDaySchema = z.number().int().min(0).max(1440)

const filterSchema = z.discriminatedUnion('kind', [
  /** `has`: carries any of the tags; `all`: carries every one; `not`: carries none of them. */
  z.object({ kind: z.literal('tag'), op: z.enum(['has', 'all', 'not']), tags: z.array(z.string().min(1)).min(1) }),
  /** Local time of day; `from` after `to` wraps past midnight. */
  z.object({ kind: z.literal('time'), from: minuteOfDaySchema, to: minuteOfDaySchema }),
  z.object({ kind: z.literal('weekday'), is: z.enum(['weekday', 'weekend']) }),
])

const matchSchema = z.enum(['all', 'any'])

/** Read top to bottom: the first layer joins its rows by its connector; each later layer joins everything above with its own rows by its own. */
const blockSchema = z
  .object({ ops: z.array(matchSchema).min(1).max(3), layers: z.array(z.array(filterSchema).min(1)).min(1).max(3) })
  .refine((b) => b.ops.length === b.layers.length, { message: 'each layer needs its connector' })

/** Which of the events tagged with the card's root count: blocks joined by `match`. */
const findSchema = z.object({ match: matchSchema, blocks: z.array(blockSchema) })

const secondsSchema = z.number().int().positive()

/** Seconds since the last counted record: before `soon` it is too soon; from `late.warn` a warning, from `late.danger` danger. */
const nowSchema = z
  .object({
    soon: secondsSchema.optional(),
    late: z
      .object({ warn: secondsSchema, danger: secondsSchema })
      .refine((l) => l.danger > l.warn, { message: 'danger must come after warn' })
      .optional(),
  })
  .refine((n) => n.soon === undefined || n.late === undefined || n.soon < n.late.warn, { message: 'soon must end before warn' })

/** `total` adds up and `last` takes the latest of the values recorded in `unit`, whichever tag carries them. */
/** `duration`: the minutes timed records lasted, apart from any unit a tag carries. */
const measureSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('times') }),
  z.object({ kind: z.literal('total'), unit: z.string() }),
  z.object({ kind: z.literal('last'), unit: z.string() }),
  z.object({ kind: z.literal('since') }),
  z.object({ kind: z.literal('duration') }),
])

const amountSchema = z.number().min(0)

const wantSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('atLeast'), n: amountSchema }),
  z
    .object({ kind: z.literal('atMost'), n: amountSchema, red: amountSchema.optional() })
    .refine((w) => w.red === undefined || w.red > w.n, { message: 'red must be above n' }),
  z
    .object({ kind: z.literal('between'), lo: amountSchema, hi: amountSchema })
    .refine((w) => w.lo <= w.hi, { message: 'lo must not exceed hi' }),
  z.object({ kind: z.literal('off') }),
])

const backSchema = z.object({
  span: z.enum(['day', 'week']),
  measure: measureSchema,
  want: wantSchema,
  /** Looking back counts other events than the home card does. */
  find: findSchema.optional(),
})

export const rulesSchema = z.object({ find: findSchema, now: nowSchema, back: backSchema.nullable() })

const choiceInputSchema = z.object({
  kind: z.literal('choice'),
  name: z.string(),
  options: z.array(z.object({ value: z.string(), label: z.string() })).min(1),
  required: z.boolean().optional(),
})

const factInputSchema = choiceInputSchema

/** The productivity card's own settings: where a day starts, the cells a day holds unless that day says otherwise, and the percentages its colour turns at. */
export const productivitySchema = z
  .object({
    dayCut: z.enum(['midnight', 'wake']),
    denom: z.number().int().min(1).max(999),
    green: z.number().int().min(0).max(999),
    purple: z.number().int().min(0).max(999),
    bar: z.boolean(),
  })
  .refine((p) => p.green <= p.purple, { message: 'green must not be above purple' })

/** The input plugins a record screen draws besides the card's single-choice questions, which take the id `choice:<key>`. */
export const SHEET_PLUGINS = ['time', 'tags', 'attachments', 'note'] as const
/** Time and tags are on every card; these may be switched off. */
export const HIDEABLE_PLUGINS = ['attachments', 'note'] as const

/** A question keeps its place in the order even while the card does not ask it, so switching it back on puts it back where it was. */
const pluginId = z
  .string()
  .refine((id) => (SHEET_PLUGINS as readonly string[]).includes(id) || /^choice:.+$/.test(id), { message: 'unknown input plugin' })

/** How one card arranges its record screen: the order it draws its plugins in, and the ones it leaves out. */
export const sheetSchema = z.object({
  order: z
    .array(pluginId)
    .refine((ids) => new Set(ids).size === ids.length, { message: 'a plugin can only be placed once' })
    .optional(),
  hidden: z
    .array(z.enum(HIDEABLE_PLUGINS))
    .refine((ids) => new Set(ids).size === ids.length, { message: 'a plugin can only be hidden once' })
    .optional(),
})

/** A card is a quick note with one tag locked in: `root` always goes on its records and brings that tag's list; `defaultTags` start picked and can be taken off. */
const cardSchema = z.object({
  id: z.string(),
  name: z.string().trim().min(1),
  root: z.string().trim().min(1),
  defaultTags: z.array(z.string()).optional(),
  hiddenTags: z.array(z.string()).optional(),
  emoji: z.string(),
  rules: rulesSchema,
  /** Keys into factInputs: the questions the card asks. */
  facts: z.array(z.string()).optional(),
  productivity: productivitySchema.optional(),
  /** How this card's record screen is arranged; the default order when it says nothing. */
  sheet: sheetSchema.optional(),
  side: z.literal('todo').optional(),
})

const tagSchema = z.object({ label: z.string().trim().min(1), emoji: z.string() })

export const tagGroupsSchema = z
  .array(z.object({ name: z.string().trim().min(1), color: z.string(), tags: z.array(tagSchema) }))
  .refine((groups) => new Set(groups.map((g) => g.name)).size === groups.length, { message: 'group names must be unique' })
  .refine((groups) => {
    const labels = groups.flatMap((g) => g.tags.map((t) => t.label))
    return new Set(labels).size === labels.length
  }, { message: 'a tag can only be in one group' })

/** Keypad rows that replace the usual amounts for one kind of number; the web app holds their components. */
export const PAD_ROWS = ['weight'] as const

/** How one kind of number is kept: its decimals, and how far a step of the number bar moves it. */
export const unitSchema = z
  .object({
    decimals: z.number().int().min(0).max(3),
    step: z.number().positive(),
  })
  .refine((u) => Number(u.step.toFixed(u.decimals)) === u.step, { message: 'a step must fit the decimals' })

/** The unit a tag carries its number in; a pinned default and a keypad row of its own came over from the old app. */
export const tagUnitSchema = z.object({
  unit: z.string().trim().min(1),
  default: z.number().min(0).optional(),
  pad: z.enum(PAD_ROWS).optional(),
})

const tagRootSchema = z.object({
  emoji: z.string().optional(),
  groups: tagGroupsSchema,
})

export const layoutSchema = z.object({
  arrangement: z.enum(['sections', 'stack']),
  cardScale: z.number().min(0.8).max(1.6).default(1),
  maxScale: z.number().min(1).max(1.6),
  align: z.enum(['left', 'center', 'right']).default('center'),
  pins: z.record(z.string(), z.object({ side: z.enum(['left', 'center', 'right']), fx: z.number().min(-1).max(1), fy: z.number().min(0).max(1) })).default({}),
})

const defaultLayout: z.infer<typeof layoutSchema> = { arrangement: 'stack', cardScale: 1, maxScale: 1.35, align: 'center', pins: {} }

export const stripSchema = z.object({
  look: z.enum(['blend', 'thin', 'cells']),
  weight: z.enum(['thick', 'thin']),
  side: z.enum(['left', 'right']),
})

const defaultStrip: z.infer<typeof stripSchema> = { look: 'blend', weight: 'thick', side: 'right' }

export const mcpSchema = z.object({ sql: z.boolean() })

const defaultMcp: z.infer<typeof mcpSchema> = { sql: false }

/** `statusWord`: where a card that has no icon for its state says it in words, or an icon in their place. */
export const appearanceSchema = z.object({
  palette: z.enum(['indigo', 'sky', 'mist', 'deep', 'green']),
  indicator: z.enum(['color', 'pill']),
  cardLayout: z.enum(['row', 'two', 'fraction']).default('two'),
  statusWord: z.enum(['corner', 'icon', 'inline']).default('corner'),
})

const defaultAppearance: z.infer<typeof appearanceSchema> = { palette: 'indigo', indicator: 'color', cardLayout: 'two', statusWord: 'corner' }

/** `hiddenCards`: the cards the timer leaves out of the ones it offers to time. */
export const timerSchema = z.object({ hiddenCards: z.array(z.string()).default([]) })

export const configSchema = z
  .object({
    cards: z.array(cardSchema),
    tagGroups: z.record(z.string(), tagRootSchema).default({}),
    factInputs: z.record(z.string(), factInputSchema).default({}),
    /** What a tag is, in the user's words; it follows the tag under every root. */
    tagNotes: z.record(z.string(), z.string().trim().min(1)).default({}),
    /** The kinds of numbers tags carry, by name, in the order they are listed. */
    units: z.record(z.string().trim().min(1), unitSchema).default({}),
    /** Which unit each tag carries its number in, the same under every card; a tag with none carries no number. */
    tagUnits: z.record(z.string(), tagUnitSchema).default({}),
    layout: layoutSchema.default(defaultLayout),
    strip: stripSchema.default(defaultStrip),
    mcp: mcpSchema.default(defaultMcp),
    appearance: appearanceSchema.default(defaultAppearance),
    timer: timerSchema.default({ hiddenCards: [] }),
  })
  .superRefine((config, ctx) => {
    for (const [tag, { unit }] of Object.entries(config.tagUnits)) {
      if (!(unit in config.units)) ctx.addIssue({ code: 'custom', message: `${tag} carries ${unit}, which is no unit` })
    }
    for (const card of config.cards) {
      if (card.id === PURE_CARD) ctx.addIssue({ code: 'custom', message: `card id ${PURE_CARD} is kept for quick notes` })
      for (const key of card.facts ?? []) {
        if (!(key in config.factInputs)) ctx.addIssue({ code: 'custom', message: `card ${card.id} uses unknown fact ${key}` })
      }
      const measure = card.rules.back?.measure
      if (measure && 'unit' in measure && !rootUnits(config, card.root).includes(measure.unit)) {
        ctx.addIssue({ code: 'custom', message: `card ${card.id} measures ${measure.unit}, which no tag of its own carries` })
      }
    }
  })

/** The units a card's records can carry, each once: its own tag's first, then those of the tags in its groups. */
export function rootUnits(config: Pick<Config, 'tagGroups' | 'tagUnits'>, root: string): string[] {
  const tags = [root, ...(config.tagGroups[root]?.groups ?? []).flatMap((g) => g.tags.map((t) => t.label))]
  return [...new Set(tags.flatMap((tag) => (config.tagUnits[tag] ? [config.tagUnits[tag].unit] : [])))]
}

/** Gives a unit another name everywhere the definitions name it. */
export function renameUnitIn(raw: RawConfig, from: string, to: string) {
  const units = (raw.units ?? {}) as Record<string, unknown>
  raw.units = Object.fromEntries(Object.entries(units).map(([name, unit]) => [name === from ? to : name, unit]))
  for (const spec of Object.values((raw.tagUnits ?? {}) as Record<string, { unit: string }>)) if (spec.unit === from) spec.unit = to
  for (const card of raw.cards) {
    const measure = (card.rules as { back?: { measure?: { unit?: string } } | null } | undefined)?.back?.measure
    if (measure?.unit === from) measure.unit = to
  }
}

export type Config = z.infer<typeof configSchema>
export type Rules = z.infer<typeof rulesSchema>
export type Find = z.infer<typeof findSchema>
export type Block = z.infer<typeof blockSchema>
export type Match = z.infer<typeof matchSchema>
export type Filter = z.infer<typeof filterSchema>
export type NowRule = z.infer<typeof nowSchema>
export type BackRule = z.infer<typeof backSchema>
export type Want = z.infer<typeof wantSchema>
export type Measure = z.infer<typeof measureSchema>
export type CardConfig = z.infer<typeof cardSchema>
export type FactInput = z.infer<typeof factInputSchema>
export type Unit = z.infer<typeof unitSchema>
export type TagUnit = z.infer<typeof tagUnitSchema>
export type TagGroup = z.infer<typeof tagGroupsSchema>[number]
export type RuleStatus = z.infer<typeof statusSchema>
export type Layout = z.infer<typeof layoutSchema>
export type StripStyle = z.infer<typeof stripSchema>
export type McpSettings = z.infer<typeof mcpSchema>
export type Appearance = z.infer<typeof appearanceSchema>
export type Productivity = z.infer<typeof productivitySchema>

export const emptyConfig: Config = {
  cards: [],
  tagGroups: {},
  factInputs: {},
  tagNotes: {},
  units: {},
  tagUnits: {},
  layout: defaultLayout,
  strip: defaultStrip,
  mcp: defaultMcp,
  appearance: defaultAppearance,
  timer: { hiddenCards: [] },
}

/** The definitions as edited: card entries keep fields this app does not model yet (memo…). */
export type RawConfig = {
  cards: Array<{ id: string } & Record<string, unknown>>
  tagGroups?: Record<string, { emoji?: string; groups: unknown }>
} & Record<string, unknown>

export interface ConfigStore {
  read(): Config
  /** Applies an edit to the raw definitions, validates the whole, and persists it. */
  update(edit: (raw: RawConfig) => void): Config
  /** Gives a unit another name everywhere, the numbers already recorded in it included. */
  renameUnit(from: string, to: string): Config
}

export function memoryStore(initial: unknown): ConfigStore {
  let raw = structuredClone(initial) as RawConfig
  const update = (edit: (raw: RawConfig) => void) => {
    const next = structuredClone(raw)
    edit(next)
    const config = configSchema.parse(next)
    raw = next
    return config
  }
  return {
    read: () => configSchema.parse(raw),
    update,
    renameUnit: (from, to) => update((next) => renameUnitIn(next, from, to)),
  }
}
