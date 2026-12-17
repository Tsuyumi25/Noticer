import type { InjectionKey, Ref } from 'vue'
import type { Attachment } from '../../attachments.ts'
import type { SheetCard } from '../CheckinSheet.vue'
import type { SheetPlugin } from './plugins.ts'

/** Whose number the bar at the foot holds: an item, or the card itself when no tag is named. */
export interface Hand {
  owner: string | null
}

/** The record being filled in, and the ways a plugin row may change it. */
export interface SheetState {
  card: SheetCard
  happenedAt: Ref<number | null>
  /** How the time reads on this screen. */
  timeLabel: Readonly<Ref<string>>
  /** How long a timed record lasted, in minutes; null for one without a duration. */
  durationText: Readonly<Ref<string | null>>
  /** The tags picked so far; null until the card's own picks have loaded. */
  tags: Readonly<Ref<string[] | null>>
  setTags: (tags: string[]) => void
  /** Whether a tag carries a number on this card. */
  isItem: (tag: string) => boolean
  /** The small number under an item: what it carries when picked, else what it last carried, else nothing. */
  itemText: (tag: string) => string
  /** The record's own number with its unit, while the card's own tag carries one; null otherwise. */
  ownText: Readonly<Ref<string | null>>
  /** Null while the bar is down. */
  hand: Readonly<Ref<Hand | null>>
  /** The tag whose unit the list from the bottom is choosing; null while it is closed. */
  unitFor: Readonly<Ref<string | null>>
  /** A tap on an item: picks it with its usual number if it was not yet, and puts it in hand. */
  takeItem: (tag: string) => void
  /** The cross on an item: takes it off with its number. */
  clearItem: (tag: string) => void
  /** A long press on a tag: the units to carry its number in rise from the bottom. */
  chooseUnit: (tag: string) => void
  /** Puts the record's own number back in hand. */
  holdOwn: () => void
  note: Ref<string>
  attachments: Ref<Attachment[]>
  /** Whether files are still uploading, which holds the record back from being saved. */
  uploading: Ref<boolean>
  /** Null until this card's questions load. */
  choices: Readonly<Ref<Record<string, string | null> | null>>
  answer: (key: string, value: string, required: boolean) => void
  /** Opens the editor a plugin declares. */
  open: (plugin: SheetPlugin) => void
  /** Opens the tag editor to arrange the groups, which the tags lying open on the record screen do not offer. */
  editTags: () => void
}

export const SHEET: InjectionKey<SheetState> = Symbol('sheet')
