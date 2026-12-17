import type { CardConfig, FactInput } from 'server/config'
import { HIDEABLE_PLUGINS } from 'server/config'
import type { ChoiceInput } from 'server/facts'
import { Clock, ListChecks, NotebookPen, Paperclip, Tag, Timer } from 'lucide-vue-next'
import type { Component } from 'vue'
import { t } from '../../i18n/index.ts'
import AttachmentsRow from './AttachmentsRow.vue'
import DurationRow from './DurationRow.vue'
import ChoiceRow from './ChoiceRow.vue'
import NoteRow from './NoteRow.vue'
import TagsRow from './TagsRow.vue'
import TimeRow from './TimeRow.vue'

/** What a tap on a plugin's row opens: an editor as tall as the screen, a keypad, or nothing when the row is where it is answered. */
export type PluginEditor = 'full' | 'pad' | 'inline'

/**
 * One input plugin of the record screen. The row component decides how tall its line is and draws everything right of
 * the name; a plugin without a `name` has no name column and fills the line itself.
 */
export interface SheetPlugin {
  id: string
  name?: string
  /** The hint drawn before the name, or alone where the row has no name column. */
  icon: Component
  row: Component
  editor: PluginEditor
  /** Neighbouring plugins of one group share a block: what happened and when, what goes with it, how it went. */
  group: 'what' | 'with' | 'how'
  /** Only a single-choice plugin: the question its row answers. */
  choice?: ChoiceInput
}

/** How a card arranges its record screen. */
export type SheetSettings = CardConfig['sheet']

/** The card's settings put these first, in their order; everything they leave out keeps the default order behind them. */
function arrange<T extends { id: string }>(list: T[], order: string[] | undefined): T[] {
  const left = new Map(list.map((item) => [item.id, item]))
  const placed: T[] = []
  for (const id of order ?? []) {
    const item = left.get(id)
    if (item) {
      placed.push(item)
      left.delete(id)
    }
  }
  return [...placed, ...left.values()]
}

/**
 * The plugins this card draws, in its own order: each question it asks is a plugin, and what it switched off is left out.
 * A record a timer made also shows how long it lasted.
 */
export function sheetPlugins({ choices, sheet, timed }: { choices: ChoiceInput[]; sheet?: SheetSettings; timed?: boolean }): SheetPlugin[] {
  const all: SheetPlugin[] = [
    { id: 'time', name: t('sheet.time'), icon: Clock, row: TimeRow, editor: 'full', group: 'what' },
    ...(timed ? [{ id: 'duration', name: t('sheet.duration'), icon: Timer, row: DurationRow, editor: 'pad', group: 'what' } satisfies SheetPlugin] : []),
    { id: 'tags', name: t('sheet.tags'), icon: Tag, row: TagsRow, editor: 'inline', group: 'what' },
    { id: 'attachments', name: t('sheet.attachments'), icon: Paperclip, row: AttachmentsRow, editor: 'inline', group: 'with' },
    { id: 'note', icon: NotebookPen, row: NoteRow, editor: 'inline', group: 'with' },
    ...choices.map(
      (choice): SheetPlugin => ({ id: `choice:${choice.key}`, name: choice.name, icon: ListChecks, row: ChoiceRow, editor: 'inline', group: 'how', choice }),
    ),
  ]
  const hidden = new Set<string>(sheet?.hidden ?? [])
  return arrange(all, sheet?.order).filter((plugin) => !hidden.has(plugin.id))
}

/** The plugins as blocks: each run of neighbours from one group, so a card that moves a plugin away splits its block. */
export function blocksOf(plugins: SheetPlugin[]): SheetPlugin[][] {
  const blocks: SheetPlugin[][] = []
  for (const plugin of plugins) {
    const last = blocks.at(-1)
    if (last && last[0]!.group === plugin.group) last.push(plugin)
    else blocks.push([plugin])
  }
  return blocks
}

/** One line of the plugin settings: whether the card draws it, and whether it may be switched off at all. */
export interface PluginChoice {
  id: string
  name: string
  on: boolean
  fixed: boolean
}

/** Every plugin this card could draw, in its own order: the ones on every card, then each question the settings define. */
export function pluginChoices({
  questions,
  facts,
  sheet,
}: {
  questions: Record<string, FactInput>
  facts: string[]
  sheet?: SheetSettings
}): PluginChoice[] {
  const hidden = new Set<string>(sheet?.hidden ?? [])
  const asked = new Set(facts)
  const all: PluginChoice[] = [
    { id: 'time', name: t('sheet.time'), on: true, fixed: true },
    { id: 'tags', name: t('sheet.tags'), on: true, fixed: true },
    { id: 'attachments', name: t('sheet.attachments'), on: !hidden.has('attachments'), fixed: false },
    { id: 'note', name: t('sheet.note'), on: !hidden.has('note'), fixed: false },
    ...Object.entries(questions).map(([key, input]): PluginChoice => ({ id: `choice:${key}`, name: input.name, on: asked.has(key), fixed: false })),
  ]
  return arrange(all, sheet?.order)
}

type Hideable = (typeof HIDEABLE_PLUGINS)[number]
const isHideable = (id: string): id is Hideable => (HIDEABLE_PLUGINS as readonly string[]).includes(id)

/** What the plugin settings save: the order of everything the card knows, what it hides, and the questions it asks. */
export function settingsBody(rows: PluginChoice[]): { sheet: { order: string[]; hidden: Hideable[] }; facts: string[] } {
  const order = rows.map((row) => row.id)
  const hidden = rows.flatMap((row) => (!row.on && isHideable(row.id) ? [row.id] : []))
  const facts = rows.flatMap((row) => (row.on && row.id.startsWith('choice:') ? [row.id.slice('choice:'.length)] : []))
  return { sheet: { order, hidden }, facts }
}
