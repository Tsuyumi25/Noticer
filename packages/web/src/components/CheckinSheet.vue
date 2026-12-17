<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { SlidersHorizontal, Trash2 } from 'lucide-vue-next'
import type { EventValue } from 'server/events'
import { computed, onMounted, onUnmounted, provide, ref, watch } from 'vue'
import { api } from '../api.ts'
import { refetchAfterEventWrite } from '../eventWrites.ts'
import { locale, t, tn } from '../i18n/index.ts'
import { useSheetDrag } from '../sheetDrag.ts'
import { PAD_ROW_COMPONENTS } from '../plugins/index.ts'
import { PRODUCTIVITY_CARD } from 'server/productivity'
import type { Attachment } from '../attachments.ts'
import { configQuery } from '../queries.ts'
import { absoluteTime, relativeTime } from '../time.ts'
import { amountText } from '../values.ts'
import EditorDock from './EditorDock.vue'
import TagPicker from './TagPicker.vue'
import TimeOffsetInput from './TimeOffsetInput.vue'
import ValuePad from './ValuePad.vue'
import { SHEET, type Hand } from './sheet/context.ts'
import NumberBar from './sheet/NumberBar.vue'
import PluginSettings from './sheet/PluginSettings.vue'
import { blocksOf, sheetPlugins, type SheetPlugin } from './sheet/plugins.ts'
import UnitChooser from './sheet/UnitChooser.vue'
import UnitEditor from './sheet/UnitEditor.vue'
import type { UnitDraft } from './sheet/unitForm.ts'
import ProductivityMeter from './ProductivityMeter.vue'
import VersionTabs from './VersionTabs.vue'
import CheckinCalendar from './CheckinCalendar.vue'
import { isDesktop } from '../viewport.ts'
import { pickedDeleted, type VersionPick } from '../versions.ts'
import type { Discarded } from '../undo.ts'

export interface SheetCard {
  id: string
  name: string
  emoji: string
}

/** A recorded event to edit instead of a new checkin. */
export interface SheetEvent {
  id: number
  eventAt: number
  note: string | null
  /** The card's own tag, which the sheet leaves out of the tags it shows; null for a quick note. */
  root: string | null
  /** The card's own tag first, then the tags someone picked. */
  tags: string[]
  values: EventValue[]
  /** How long it lasted in seconds, when a timer made it. */
  duration: number | null
  facts: Record<string, string>
  attachments: Attachment[]
}

/** What a sheet closed without saving held, to bring it back as it was. */
export interface CheckinDraft {
  at: number | null
  note: string
  attachments: Attachment[]
  tags: string[]
  choices: Record<string, string | null>
  values: EventValue[]
  duration: number | null
}

/** `draft`: what the sheet reopens with after its discard was undone. */
const props = defineProps<{ card: SheetCard; event?: SheetEvent; draft?: CheckinDraft; versions?: VersionPick; instant?: boolean; docked?: boolean }>()
/** `close` carries what was thrown away when it closed with changes it never saved. */
const emit = defineEmits<{ close: [discarded?: Discarded<CheckinDraft>]; version: [index: number] }>()
const gone = computed(() => pickedDeleted(props.versions))
/** The productivity card picks its own number on a grid of the day's cells instead of the number bar. */
const productive = props.card.id === PRODUCTIVITY_CARD

const note = ref(props.draft?.note ?? props.event?.note ?? '')
const attachments = ref<Attachment[]>([...(props.draft?.attachments ?? props.event?.attachments ?? [])])
const uploading = ref(false)
/** The tags someone picked, the card's own left out; null until the picker loads this card's preselected tags. */
const tags = ref<string[] | null>(props.draft ? [...props.draft.tags] : props.event ? props.event.tags.filter((tag) => tag !== props.event!.root) : null)
function onTags(next: string[]) {
  tags.value = next
}
/** One number for the record itself, and one for each item that carries one. */
const values = ref<EventValue[]>([])
/** When it happened, in ms; null means now. */
const happenedAt = ref<number | null>(props.draft ? props.draft.at : props.event ? props.event.eventAt * 1000 : null)
/** How long a timed record lasted, in seconds; only a record a timer made has one. */
const duration = ref<number | null>(props.draft ? props.draft.duration : (props.event?.duration ?? null))
const durationText = computed(() => (duration.value === null ? null : tn('time.minutes', Math.floor(duration.value / 60))))
const timeLabel = computed(() => {
  if (happenedAt.value === null) return t('time.now')
  const now = Date.now()
  const at = absoluteTime(happenedAt.value, now)
  return isDesktop.value && !props.docked ? `${relativeTime(happenedAt.value, now)} · ${at}` : at
})

const { data: inputs } = useQuery({
  queryKey: computed(() => ['cardInputs', props.card.id]),
  queryFn: async () => {
    const res = await api.cards[':cardId'].inputs.$get({ param: { cardId: props.card.id } })
    if (!res.ok) throw new Error(`inputs: ${res.status}`)
    return res.json()
  },
})
const { data: config } = useQuery(configQuery)
/** The card's own tag, whose number is the record's own. */
const rootTag = computed(() => config.value?.cards.find((c) => c.id === props.card.id)?.root ?? props.event?.root ?? null)
/** Null until this card's inputs load. */
const choices = ref<Record<string, string | null> | null>(null)

// ---------- the numbers ----------
const valueOf = (owner: string | null) => values.value.find((v) => v.tag === owner) ?? null
/** How a tag carries its number on this card; the card's own tag when none is named. */
const itemOf = (owner: string | null) => {
  const tag = owner ?? rootTag.value
  return inputs.value?.items.find((x) => x.tag === tag) ?? null
}
/** A tag the bar can take: one that carries a unit, or one this record already holds a number on. */
const isItem = (tag: string) => itemOf(tag) !== null || valueOf(tag) !== null
/** The card's own number, when it is the bar's to set; the gauge card sets its own in cells. */
const ownItem = computed(() => (productive ? null : itemOf(null)))
/** A number in the unit it was recorded in. */
const amountOfValue = (v: EventValue) => amountText(v.value, v.unit, config.value?.units[v.unit]?.decimals)

/** What the sheet holds, to tell whether closing throws anything away. */
const state = () =>
  JSON.stringify({
    at: happenedAt.value,
    tags: [...(tags.value ?? [])].sort(),
    values: [...values.value].sort((a, b) => String(a.tag).localeCompare(String(b.tag))),
    duration: duration.value,
    choices: choices.value,
    note: note.value.trim(),
    attachments: attachments.value.map((a) => a.id),
  })
/** What the sheet opened with; a reopened sheet came back with what was thrown away, and so always differs. */
let initial = ''
const ready = ref(false)
const dirty = computed(() => ready.value && state() !== initial)

/** Whose number the bar holds; null while it is down. */
const hand = ref<Hand | null>(null)
const ownHand = () => (ownItem.value ? { owner: null } : null)

// Once the card's tags, numbers and questions are in, the record starts: a new one with the card's own number and each
// preselected item at what they last carried. Numbers keep the unit they were recorded in.
watch(
  [inputs, tags, config],
  () => {
    const list = inputs.value
    if (!list || tags.value === null || !config.value || ready.value) return
    const recorded = props.event?.facts ?? {}
    choices.value = Object.fromEntries(list.choices.map((i) => [i.key, recorded[i.key] ?? null]))
    if (props.event) values.value = props.event.values
    else {
      const own = ownItem.value
      values.value = [
        ...(own && own.default !== null ? [{ tag: null, value: own.default, unit: own.unit }] : []),
        ...tags.value.flatMap((tag) => {
          const item = itemOf(tag)
          return item && item.default !== null ? [{ tag, value: item.default, unit: item.unit }] : []
        }),
      ]
    }
    hand.value = ownHand()
    if (props.draft) {
      choices.value = { ...props.draft.choices }
      values.value = props.draft.values
    } else initial = state()
    ready.value = true
  },
  { immediate: true },
)

// A tag taken off takes its number along.
watch(tags, (next) => {
  const kept = new Set(next ?? [])
  if (values.value.some((v) => v.tag !== null && !kept.has(v.tag))) values.value = values.value.filter((v) => v.tag === null || kept.has(v.tag))
})

/** Sets an owner's number, picking a tag not yet picked; null leaves it blank. */
function setNumber(owner: string | null, value: number | null) {
  const unit = itemOf(owner)?.unit
  if (unit === undefined) return
  values.value = [...values.value.filter((v) => v.tag !== owner), ...(value === null ? [] : [{ tag: owner, value, unit }])]
  if (owner !== null && value !== null && !(tags.value ?? []).includes(owner)) tags.value = [...(tags.value ?? []), owner]
}

function takeItem(tag: string) {
  hand.value = { owner: tag }
  if ((tags.value ?? []).includes(tag)) return
  tags.value = [...(tags.value ?? []), tag]
  const last = itemOf(tag)?.default ?? null
  if (last !== null) setNumber(tag, last)
}

function clearItem(tag: string) {
  tags.value = (tags.value ?? []).filter((x) => x !== tag)
  if (hand.value?.owner === tag) hand.value = ownHand()
}

function holdOwn() {
  hand.value = ownHand()
}

/** Under an item: the number it carries when picked; else the one it last carried, faded. */
function itemText(tag: string): string {
  if ((tags.value ?? []).includes(tag)) {
    const carried = valueOf(tag)
    return carried ? amountOfValue(carried) : ''
  }
  const item = itemOf(tag)
  return item?.default == null ? '' : amountText(item.default, item.unit, item.decimals)
}

const ownText = computed(() => {
  if (!ownItem.value) return null
  const own = valueOf(null)
  return own ? amountOfValue(own) : `— ${ownItem.value.unit}`
})

// ---------- choosing a tag's unit ----------
const unitFor = ref<string | null>(null)
const unitError = ref('')

function chooseUnit(tag: string) {
  unitFor.value = tag
  unitError.value = ''
  openEditor('units', false)
}

/** Every unit with how it keeps numbers, and the one the tag being chosen for is in. */
const unitChoice = computed(() => ({
  units: Object.entries(config.value?.units ?? {}).map(([name, unit]) => ({ name, ...unit })),
  current: unitFor.value === null ? null : (config.value?.tagUnits[unitFor.value]?.unit ?? null),
  locked: config.value?.cards.some((c) => c.root === unitFor.value) ?? false,
}))

/** Puts the tag into a unit for every card from now on, or takes it out; the record keeps everything else. */
async function setUnit(unit: string | null) {
  const tag = unitFor.value
  if (tag === null) return
  unitError.value = ''
  const res = await api['tag-units'][':tag'].$put({ param: { tag }, json: { unit } })
  if (!res.ok) {
    const body = res.status === 422 ? ((await res.json()) as { card?: string }) : {}
    const card = config.value?.cards.find((c) => c.id === body.card)
    unitError.value = card ? t('units.inUse', { card: card.name }) : t('units.saveFailed', { status: res.status })
    return
  }
  await Promise.all(['cardInputs', 'config', 'rules'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
  askClose('done')
  // A tag given a unit goes in hand, ready for its number; one that stops carrying a number gives the bar back.
  if (unit !== null) hand.value = { owner: tag }
  else if (hand.value?.owner === tag) hand.value = ownHand()
}

async function createUnit(draft: UnitDraft) {
  unitError.value = ''
  const res = await api.units.$post({ json: { name: draft.name, unit: { decimals: draft.decimals, step: draft.step } } })
  if (!res.ok) {
    unitError.value = res.status === 409 ? t('units.exists', { name: draft.name }) : t('units.saveFailed', { status: res.status })
    return
  }
  await setUnit(draft.name)
}

/** The bar above the buttons: whose number it is and how it is kept. */
const bar = computed(() => {
  const h = hand.value
  const item = h && itemOf(h.owner)
  if (!item) return null
  const held = valueOf(h.owner)
  return { label: h.owner ?? props.card.name, item, value: held?.unit === item.unit ? held.value : null }
})
/** The list keeps room under its end once the bar has come up, so the bar going down again moves nothing. */
const barRoom = ref(false)
watch(bar, (b) => {
  if (b) barRoom.value = true
})

// ---------- the productivity card ----------
const dayAt = computed(() => (happenedAt.value === null ? undefined : Math.floor(happenedAt.value / 1000)))
const { data: day } = useQuery({
  queryKey: computed(() => ['productivityDay', dayAt.value ?? 'now', props.event?.id ?? null]),
  enabled: productive,
  queryFn: async () => {
    const query = { ...(dayAt.value === undefined ? {} : { at: String(dayAt.value) }), ...(props.event ? { except: String(props.event.id) } : {}) }
    const res = await api.productivity.day.$get({ query })
    if (!res.ok) throw new Error(`productivity day: ${res.status}`)
    return res.json()
  },
})
const pickedCells = computed(() => valueOf(null)?.value ?? 0)
function pickCells(n: number) {
  setNumber(null, n > 0 ? n : null)
}
const setDenom = useMutation({
  mutationFn: async (denom: number) => {
    const res = await api.productivity.day.$put({ json: { ...(dayAt.value === undefined ? {} : { at: dayAt.value }), denom } })
    if (!res.ok) throw new Error(`productivity day: ${res.status}`)
  },
  onSuccess: () => {
    for (const key of ['productivityDay', 'dashboard']) queryClient.invalidateQueries({ queryKey: [key] })
  },
})

const missing = computed(() => (inputs.value?.choices ?? []).filter((i) => i.required && choices.value?.[i.key] == null).map((i) => i.name))
/** A tap answers a question; another tap takes the answer back, unless the question must be answered. */
function answer(key: string, value: string, required: boolean) {
  choices.value![key] = choices.value![key] === value && !required ? null : value
}

/** Whether the tag editor is arranging the groups rather than picking. */
const editing = ref(false)
const picker = ref<InstanceType<typeof TagPicker> | null>(null)

// ---------- the list ----------
/** The plugins this card draws, each one line of the list, in the order its own settings put them. */
const plugins = computed(() =>
  sheetPlugins({
    choices: inputs.value?.choices ?? [],
    sheet: config.value?.cards.find((c) => c.id === props.card.id)?.sheet,
    timed: props.event?.duration != null || duration.value !== null,
  }),
)
const blocks = computed(() => blocksOf(plugins.value))

// ---------- the editor ----------
type EditorKind = 'time' | 'tags' | 'value' | 'units' | 'unit' | 'plugins' | 'duration'
/** The editor up from the bottom: which one, how tall, and everything it may change, to put back when it is cancelled. */
const editor = ref<{ kind: EditorKind; full: boolean; before: string } | null>(null)
/** Set once an editor is on its way out, so a second tap while it slides away changes nothing. */
let closing = false
const dock = ref<InstanceType<typeof EditorDock> | null>(null)
const timeInput = ref<InstanceType<typeof TimeOffsetInput> | null>(null)
const TITLES = { time: 'sheet.time', tags: 'sheet.tags', unit: 'units.newTitle', plugins: 'sheet.plugins', duration: 'sheet.duration' } as const
function editorTitle(kind: EditorKind) {
  if (kind === 'value') return bar.value?.label ?? ''
  if (kind === 'units') return t('units.choose', { tag: unitFor.value ?? '' })
  return t(TITLES[kind])
}
/** The way out an editor offers: the keypad and the units bring their own, the plugin settings save as they go. */
const editorActions = (kind: EditorKind) => (kind === 'value' || kind === 'units' || kind === 'unit' || kind === 'duration' ? 'none' : kind === 'plugins' ? 'done' : 'both')
/** What the keypad sets: the number in hand. */
const pad = computed(() => (editor.value?.kind === 'value' && bar.value?.item ? { owner: hand.value!.owner, item: bar.value.item } : null))

function snapshot() {
  return JSON.stringify({ at: happenedAt.value, tags: tags.value, values: values.value, duration: duration.value })
}
function openEditor(kind: EditorKind, full: boolean) {
  closing = false
  editor.value = { kind, full, before: snapshot() }
}
/** A plugin whose row is the editor itself never asks for one. */
function open(plugin: SheetPlugin) {
  if (plugin.editor !== 'inline') openEditor(plugin.id as EditorKind, plugin.editor === 'full')
}
function editTags() {
  editing.value = true
  openEditor('tags', true)
}

/** Every way out of an editor goes through the editor itself, so it slides away before the sheet takes it down. */
function askClose(kind: 'cancel' | 'done') {
  closing = true
  if (dock.value) dock.value.close(kind)
  else if (kind === 'cancel') cancelEditor()
  else closeEditor()
}
function endEditor() {
  editor.value = null
  editing.value = false
  unitFor.value = null
}
function closeEditor() {
  if (editor.value?.kind === 'time') timeInput.value?.commit()
  endEditor()
}
function cancelEditor() {
  const before = editor.value?.before
  endEditor()
  if (!before) return
  const kept = JSON.parse(before) as { at: number | null; tags: string[] | null; values: EventValue[]; duration: number | null }
  happenedAt.value = kept.at
  tags.value = kept.tags
  values.value = kept.values
  duration.value = kept.duration
}
function padDone(value: number | null) {
  if (closing) return
  if (pad.value) setNumber(pad.value.owner, value)
  askClose('done')
}
function padRemove() {
  if (closing) return
  const owner = pad.value?.owner
  if (owner === null) setNumber(null, null)
  else if (owner !== undefined) clearItem(owner)
  askClose('done')
}
function durationDone(minutes: number | null) {
  if (closing) return
  duration.value = minutes === null ? null : minutes * 60
  askClose('done')
}

provide(SHEET, {
  card: props.card,
  happenedAt,
  timeLabel,
  durationText,
  tags,
  setTags: onTags,
  isItem,
  itemText,
  ownText,
  hand,
  unitFor,
  takeItem,
  clearItem,
  chooseUnit,
  holdOwn,
  note,
  attachments,
  uploading,
  choices,
  answer,
  open,
  editTags,
})

const queryClient = useQueryClient()
function refresh() {
  refetchAfterEventWrite(queryClient)
  leave()
}
const submit = useMutation({
  mutationFn: async () => {
    const facts: Record<string, string> = {}
    for (const [key, v] of Object.entries(choices.value ?? {})) if (v !== null) facts[key] = v
    const json = {
      note: note.value,
      tags: tags.value ?? [],
      values: values.value.map((v) => ({ ...(v.tag === null ? {} : { tag: v.tag }), value: v.value, unit: v.unit })),
      facts,
      attachments: attachments.value.map((a) => a.id),
    }
    const res = props.event
      ? await api.events[':id'].$put({
          param: { id: String(props.event.id) },
          json: { ...json, eventAt: Math.floor((happenedAt.value ?? Date.now()) / 1000), duration: duration.value },
        })
      : await api.checkin.$post({
          json: { ...json, cardId: props.card.id, timeOffset: happenedAt.value === null ? 0 : Math.min(0, Math.round((happenedAt.value - Date.now()) / 1000)) },
        })
    if (!res.ok) throw new Error(t('sheet.submitFailed', { status: res.status }))
  },
  onSuccess: refresh,
})
const remove = useMutation({
  mutationFn: async () => {
    const res = await api.events[':id'].$delete({ param: { id: String(props.event!.id) } })
    if (!res.ok) throw new Error(t('sheet.deleteFailed', { status: res.status }))
  },
  onSuccess: () => {
    deleting.value = false
    refresh()
  },
})

/** What closing threw away, handed to whoever opened the sheet so it can offer it back. */
let discarded: Discarded<CheckinDraft> | undefined
const deleting = ref(false)

const docked = props.docked === true
const centered = isDesktop.value && !docked
const floating = centered || docked
const overlayClass = floating ? 'absolute inset-0 flex items-center justify-center bg-black/40 p-4' : 'absolute inset-0 flex items-end bg-black/40'
const panelClass = floating ? 'w-full max-w-sm rounded-2xl bg-white p-4' : 'w-full rounded-t-2xl bg-white p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]'

const { sheet, sheetStyle, backdrop, animated, leaving, leave, isLeaveEnd, onTouchStart, onTouchMove, onTouchEnd } =
  useSheetDrag({
    onRequestClose: requestClose,
    // An open editor owns the screen, and painting cells is no pull on the sheet.
    canDrag: (e) => !deleting.value && editor.value === null && !(e.target as Element).closest('[data-cells]'),
    instant: props.instant,
    centered,
    docked,
    onLeft: () => emit('close', discarded),
  })

/** Closing never asks: what was not saved goes along, to be taken back. */
function requestClose() {
  if (leaving.value) return
  if (dirty.value)
    discarded = {
      message: t(props.event ? 'undo.recordEdit' : 'undo.record', { card: props.card.name }),
      draft: {
        at: happenedAt.value,
        note: note.value,
        attachments: attachments.value,
        tags: tags.value ?? [],
        choices: { ...choices.value },
        values: values.value,
        duration: duration.value,
      },
    }
  leave()
}

defineExpose({ dirty, requestClose })

function onTransitionEnd(e: TransitionEvent) {
  if (isLeaveEnd(e)) emit('close', discarded)
}

function onKeydown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (editor.value) askClose('cancel')
  else if (deleting.value) deleting.value = false
  else requestClose()
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body" :disabled="docked">
    <div :class="docked ? 'relative h-full' : 'fixed inset-0 z-50'">
      <div v-if="!docked" class="absolute inset-0 bg-black" :class="{ 'sheet-animated': animated }" :style="{ opacity: backdrop }" @click="centered && requestClose()" />
      <section
        ref="sheet"
        :class="[docked ? 'docked-sheet' : centered ? 'center-dialog' : 'full-sheet', { 'sheet-animated': animated }]"
        :style="sheetStyle"
        @touchstart="onTouchStart"
        @touchmove="onTouchMove"
        @touchend="onTouchEnd"
        @touchcancel="onTouchEnd"
        @transitionend="onTransitionEnd"
      >
        <div class="relative flex min-h-0 min-w-0 flex-1 flex-col">
          <div v-if="!floating" class="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-zinc-300" />
          <div class="flex shrink-0 items-center justify-between py-1 pr-2 pl-4">
            <h2 class="text-lg font-semibold">{{ card.emoji }} {{ card.name }}</h2>
            <button class="flex h-11 w-11 items-center justify-center text-zinc-400" :aria-label="t('sheet.plugins')" @click="openEditor('plugins', false)">
              <SlidersHorizontal :size="18" />
            </button>
          </div>
          <VersionTabs v-if="versions" :pick="versions" @pick="emit('version', $event)" />
          <div v-if="!gone" class="sheet-list min-h-0 flex-1 overflow-y-auto overscroll-contain px-4" :class="barRoom ? 'pb-[148px]' : 'pb-3'">
            <section v-for="block in blocks" :key="block[0]!.id" class="grp">
              <component :is="plugin.row" v-for="plugin in block" :key="plugin.id" :plugin="plugin" />
            </section>
            <ProductivityMeter
              v-if="productive && day"
              :day="day"
              :model-value="pickedCells"
              :tags="tags ?? []"
              @update:model-value="pickCells"
              @denom="setDenom.mutate"
            />
          </div>
          <div class="relative shrink-0">
            <Transition name="bar">
              <NumberBar
                v-if="bar && !gone"
                class="absolute inset-x-0 bottom-full border-t border-zinc-200 bg-white"
                :label="bar.label"
                :item="bar.item"
                :value="bar.value"
                @set="setNumber(hand!.owner, $event)"
                @keypad="openEditor('value', false)"
              />
            </Transition>
            <footer class="relative border-t border-zinc-200 bg-white px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
              <p v-if="missing.length" class="mb-2 text-center text-sm text-zinc-500">
                {{ t('sheet.missing', { names: new Intl.ListFormat(locale).format(missing) }) }}
              </p>
              <p v-else-if="submit.error.value" class="mb-2 text-center text-sm text-red-600">{{ submit.error.value.message }}</p>
              <div v-if="gone" class="flex gap-3">
                <button class="h-12 flex-1 rounded-xl bg-zinc-100 font-semibold" @click="requestClose">{{ t('common.cancel') }}</button>
                <button class="h-12 flex-1 rounded-xl bg-red-600 font-semibold text-white" @click="deleting = true">{{ t('sheet.delete') }}</button>
              </div>
              <div v-else class="flex gap-3">
                <button
                  v-if="event"
                  class="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-red-50 text-red-600"
                  :aria-label="t('sheet.delete')"
                  @click="deleting = true"
                >
                  <Trash2 :size="20" />
                </button>
                <button class="h-12 flex-1 rounded-xl bg-zinc-100 font-semibold" @click="requestClose">{{ t('common.cancel') }}</button>
                <button
                  class="h-12 flex-1 rounded-xl bg-indigo-600 font-semibold text-white disabled:opacity-40"
                  :disabled="choices === null || missing.length > 0 || uploading || submit.isPending.value || leaving || (productive && pickedCells === 0)"
                  @click="submit.mutate()"
                >
                  {{ t(event ? 'sheet.save' : 'sheet.submit') }}
                </button>
              </div>
            </footer>
          </div>

          <EditorDock
            v-if="editor"
            ref="dock"
            :key="editor.kind"
            :title="editorTitle(editor.kind)"
            :full="editor.full"
            :actions="editorActions(editor.kind)"
            @cancel="cancelEditor"
            @done="closeEditor"
          >
            <TimeOffsetInput v-if="editor.kind === 'time'" ref="timeInput" v-model="happenedAt" />
            <ValuePad
              v-else-if="editor.kind === 'duration'"
              :unit="t('timer.minutes')"
              :decimals="0"
              :value="duration === null ? null : Math.floor(duration / 60)"
              :candidates="[]"
              skippable
              @done="durationDone"
              @cancel="askClose('cancel')"
            />
            <div v-else-if="editor.kind === 'tags'" class="px-4 pb-2">
              <TagPicker ref="picker" :card-id="card.id" :editing="editing" :model-value="tags" @update:model-value="onTags" />
              <button class="mt-4 h-12 w-full rounded-xl bg-zinc-100 font-semibold" @click="picker?.addGroup()">{{ t('sheet.addGroup') }}</button>
            </div>
            <!-- The keypad keeps what was typed for one owner; tapping another item while it is open starts it afresh. -->
            <ValuePad
              v-else-if="editor.kind === 'value' && pad"
              :key="JSON.stringify(pad.owner)"
              :unit="pad.item.unit"
              :decimals="pad.item.decimals"
              :value="valueOf(pad.owner)?.value ?? null"
              :candidates="pad.item.candidates"
              :fallback="pad.item.default"
              :row="pad.item.pad ? PAD_ROW_COMPONENTS[pad.item.pad] : undefined"
              skippable
              removable
              @done="padDone"
              @remove="padRemove"
              @cancel="askClose('cancel')"
            />
            <UnitChooser
              v-else-if="editor.kind === 'units'"
              :units="unitChoice.units"
              :current="unitChoice.current"
              :tag="unitFor ?? ''"
              :locked="unitChoice.locked"
              :error="unitError"
              @choose="setUnit"
              @create="unitError = ''; openEditor('unit', false)"
              @cancel="askClose('cancel')"
            />
            <UnitEditor v-else-if="editor.kind === 'unit'" :error="unitError" @save="createUnit" @cancel="askClose('cancel')" />
            <PluginSettings v-else-if="editor.kind === 'plugins'" :card-id="card.id" />
          </EditorDock>
        </div>
        <CheckinCalendar v-if="centered" :key="card.id" :card-id="card.id" :at="happenedAt" />
      </section>

      <div v-if="deleting" :class="overlayClass" @click.self="deleting = false">
        <div role="alertdialog" :aria-label="t('sheet.deleteTitle')" :class="panelClass">
          <p class="mb-4 text-center font-semibold">{{ t('sheet.deleteTitle') }}</p>
          <p v-if="remove.error.value" class="mb-2 text-center text-sm text-red-600">{{ remove.error.value.message }}</p>
          <button
            class="mb-2 h-12 w-full rounded-xl bg-red-500 font-semibold text-white disabled:opacity-40"
            :disabled="remove.isPending.value"
            @click="remove.mutate()"
          >
            {{ t('sheet.delete') }}
          </button>
          <button class="h-12 w-full rounded-xl bg-zinc-100 font-semibold" @click="deleting = false">{{ t('common.cancel') }}</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style src="./sheet/rows.css"></style>
<style scoped>
/* The bar rises from behind the buttons, over the end of the list. */
.bar-enter-active,
.bar-leave-active {
  transition: transform 200ms ease;
}
.bar-enter-from,
.bar-leave-to {
  transform: translateY(100%);
}
</style>
