import type { ValueInput } from 'server/facts'
import type { InjectionKey, Ref } from 'vue'
import type { Attachment } from '../../attachments.ts'
import type { SheetCard } from '../CheckinSheet.vue'
import type { SheetPlugin } from './plugins.ts'

/** The record being filled in, and the ways a plugin row may change it. */
export interface SheetState {
  card: SheetCard
  happenedAt: Ref<number | null>
  /** How the time reads on this screen. */
  timeLabel: Readonly<Ref<string>>
  /** The tags picked so far; null until the card's own picks have loaded. */
  tags: Readonly<Ref<string[] | null>>
  setTags: (tags: string[]) => void
  /** The tags that carry a number on this card, as the keypad offers them. */
  values: Readonly<Ref<ValueInput[]>>
  /** The number each value tag carries; null when it is left blank. */
  amounts: Readonly<Ref<Record<string, number | null>>>
  /** The tag whose number the keypad is setting. */
  pad: Readonly<Ref<string | null>>
  openValue: (tag: string) => void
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
