<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { SlidersHorizontal, Trash2 } from 'lucide-vue-next'
import { computed, onMounted, onUnmounted, provide, ref, watch } from 'vue'
import { api } from '../api.ts'
import { refetchAfterEventWrite } from '../eventWrites.ts'
import { locale, t } from '../i18n/index.ts'
import { useSheetDrag } from '../sheetDrag.ts'
import { PAD_ROW_COMPONENTS } from '../plugins/index.ts'
import { PRODUCTIVITY_CARD } from 'server/productivity'
import type { Attachment } from '../attachments.ts'
import { configQuery } from '../queries.ts'
import { absoluteTime, relativeTime } from '../time.ts'
import EditorDock from './EditorDock.vue'
import TagPicker from './TagPicker.vue'
import TimeOffsetInput from './TimeOffsetInput.vue'
import ValuePad from './ValuePad.vue'
import { SHEET } from './sheet/context.ts'
import PluginSettings from './sheet/PluginSettings.vue'
import { blocksOf, sheetPlugins, type SheetPlugin } from './sheet/plugins.ts'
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
  tags: string[]
  facts: Record<string, string | number | boolean>
  attachments: Attachment[]
}

/** What a sheet closed without saving held, to bring it back as it was. */
export interface CheckinDraft {
  at: number | null
  note: string
  attachments: Attachment[]
  tags: string[]
  choices: Record<string, string | null>
  amounts: Record<string, number | null>
}

/** `draft`: what the sheet reopens with after its discard was undone. */
const props = defineProps<{ card: SheetCard; event?: SheetEvent; draft?: CheckinDraft; versions?: VersionPick; instant?: boolean; docked?: boolean }>()
/** `close` carries what was thrown away when it closed with changes it never saved. */
const emit = defineEmits<{ close: [discarded?: Discarded<CheckinDraft>]; version: [index: number] }>()
const gone = computed(() => pickedDeleted(props.versions))
/** The productivity card picks its own tag's number on a grid of the day's cells instead of a keypad. */
const productive = props.card.id === PRODUCTIVITY_CARD

const initialNote = props.event?.note ?? ''
const note = ref(props.draft?.note ?? initialNote)
const initialAttachments = (props.event?.attachments ?? []).map((a) => a.id).join('\n')
const attachments = ref<Attachment[]>([...(props.draft?.attachments ?? props.event?.attachments ?? [])])
const uploading = ref(false)
/** Null until the picker loads this card's preselected tags; a reopened sheet has its own already. */
const tags = ref<string[] | null>(props.draft ? [...props.draft.tags] : props.event ? [...props.event.tags] : null)
let initialTags: string | null = props.event ? [...props.event.tags].sort().join('\n') : null
function onTags(next: string[]) {
  if (tags.value === null) initialTags = [...next].sort().join('\n')
  tags.value = next
}
/** When it happened, in ms; null means now. */
const initialHappenedAt = props.event ? props.event.eventAt * 1000 : null
const happenedAt = ref<number | null>(props.draft ? props.draft.at : initialHappenedAt)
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
/** Null until this card's inputs load. */
const choices = ref<Record<string, string | null> | null>(null)
/** The number each picked value tag, and each of the card's own value tags, carries; null when left blank. */
const amounts = ref<Record<string, number | null>>({})
/** The tag whose number the keypad is setting. */
const pad = ref<string | null>(null)

type EditorKind = 'time' | 'tags' | 'value' | 'plugins'
/** The editor up from the bottom: which one, how tall, and everything it may change, to put back when it is cancelled. */
const editor = ref<{ kind: EditorKind; full: boolean; before: string } | null>(null)
/** Set once an editor is on its way out, so a second tap while it slides away changes nothing. */
let closing = false
let initialAmounts = ''
let initialChoices = ''
watch(
  inputs,
  (list) => {
    if (!list || choices.value !== null) return
    const recorded = props.event?.facts ?? {}
    choices.value = Object.fromEntries(list.choices.map((i) => [i.key, typeof recorded[i.key] === 'string' ? (recorded[i.key] as string) : null]))
    for (const v of list.values) {
      if (props.event) {
        const value = recorded[`${v.tag}:${v.unit}`]
        if (typeof value === 'number') amounts.value[v.tag] = value
        else if (v.auto || tags.value?.includes(v.tag)) amounts.value[v.tag] = null
      } else if (v.auto || tags.value?.includes(v.tag)) amounts.value[v.tag] = v.default
    }
    initialAmounts = JSON.stringify(amounts.value)
    initialChoices = JSON.stringify(choices.value)
    const first = list.values.find((v) => v.auto && v.open)?.tag
    // The number that opens a record comes up at once when its usual amount is not to be trusted.
    if (!props.event && !productive && !props.draft && first) openValue(first)
    if (!props.event && productive) {
      for (const v of list.values) if (v.auto) amounts.value[v.tag] = null
      initialAmounts = JSON.stringify(amounts.value)
    }
    // A reopened sheet comes back with what was thrown away, and so still differs from what it opened with.
    if (props.draft) {
      choices.value = { ...props.draft.choices }
      amounts.value = { ...props.draft.amounts }
    }
  },
  { immediate: true },
)
const specOf = computed(() => new Map((inputs.value?.values ?? []).map((v) => [v.tag, v])))
const autoValues = computed(() => (inputs.value?.values ?? []).filter((v) => v.auto))

const cellsTag = computed(() => (productive ? (autoValues.value[0]?.tag ?? null) : null))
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
const pickedCells = computed(() => (cellsTag.value === null ? 0 : (amounts.value[cellsTag.value] ?? 0)))
function pickCells(n: number) {
  if (cellsTag.value !== null) amounts.value[cellsTag.value] = n > 0 ? n : null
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

// Picking a value tag puts in its default; dropping it drops the number.
watch(tags, (next, prev) => {
  const now = new Set(next ?? [])
  for (const tag of now) if (!(tag in amounts.value) && specOf.value.has(tag)) amounts.value[tag] = specOf.value.get(tag)!.default
  for (const tag of prev ?? []) if (!now.has(tag) && !specOf.value.get(tag)?.auto) delete amounts.value[tag]
})

function setAmount(tag: string, value: number | null) {
  amounts.value[tag] = value
  if (!specOf.value.get(tag)?.auto && !(tags.value ?? []).includes(tag)) tags.value = [...(tags.value ?? []), tag]
}
function dropAmount(tag: string) {
  if (specOf.value.get(tag)?.auto) amounts.value[tag] = null
  else tags.value = (tags.value ?? []).filter((t) => t !== tag)
}
const padValue = computed(() => (pad.value === null ? null : pad.value in amounts.value ? amounts.value[pad.value]! : (specOf.value.get(pad.value)?.default ?? null)))

const missing = computed(() => (inputs.value?.choices ?? []).filter((i) => i.required && choices.value?.[i.key] == null).map((i) => i.name))
/** A tap answers a question; another tap takes the answer back, unless the question must be answered. */
function answer(key: string, value: string, required: boolean) {
  choices.value![key] = choices.value![key] === value && !required ? null : value
}

const dirty = computed(
  () =>
    note.value.trim() !== initialNote.trim() ||
    happenedAt.value !== initialHappenedAt ||
    (tags.value !== null && [...tags.value].sort().join('\n') !== initialTags) ||
    (choices.value !== null && JSON.stringify(choices.value) !== initialChoices) ||
    JSON.stringify(amounts.value) !== initialAmounts ||
    attachments.value.map((a) => a.id).join('\n') !== initialAttachments,
)

/** Whether the tag editor is arranging the groups rather than picking. */
const editing = ref(false)
const picker = ref<InstanceType<typeof TagPicker> | null>(null)

// ---------- the list ----------
const { data: config } = useQuery(configQuery)
/** The plugins this card draws, each one line of the list, in the order its own settings put them. */
const plugins = computed(() =>
  sheetPlugins({ choices: inputs.value?.choices ?? [], sheet: config.value?.cards.find((c) => c.id === props.card.id)?.sheet }),
)
const blocks = computed(() => blocksOf(plugins.value))

// ---------- the editor ----------
const dock = ref<InstanceType<typeof EditorDock> | null>(null)
const timeInput = ref<InstanceType<typeof TimeOffsetInput> | null>(null)
const TITLES = { time: 'sheet.time', tags: 'sheet.tags', plugins: 'sheet.plugins' } as const
const editorTitle = (kind: EditorKind) => (kind === 'value' ? (pad.value ?? '') : t(TITLES[kind]))
/** The way out an editor offers: the keypad brings its own, the plugin settings save as they go. */
const editorActions = (kind: EditorKind) => (kind === 'value' ? 'none' : kind === 'plugins' ? 'done' : 'both')

function snapshot() {
  return JSON.stringify({ at: happenedAt.value, tags: tags.value, amounts: amounts.value })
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
function openValue(tag: string) {
  pad.value = tag
  openEditor('value', false)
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
  pad.value = null
}
function closeEditor() {
  if (editor.value?.kind === 'time') timeInput.value?.commit()
  endEditor()
}
function cancelEditor() {
  const before = editor.value?.before
  endEditor()
  if (!before) return
  const kept = JSON.parse(before) as { at: number | null; tags: string[] | null; amounts: Record<string, number | null> }
  happenedAt.value = kept.at
  tags.value = kept.tags
  amounts.value = kept.amounts
}
function padDone(value: number | null) {
  if (closing) return
  if (pad.value) setAmount(pad.value, value)
  askClose('done')
}
function padRemove() {
  if (closing) return
  if (pad.value) dropAmount(pad.value)
  askClose('done')
}

provide(SHEET, {
  card: props.card,
  happenedAt,
  timeLabel,
  tags,
  setTags: onTags,
  // The gauge card's own number is its cells, which the meter below the list sets.
  values: computed(() => (inputs.value?.values ?? []).filter((v) => !(productive && v.auto))),
  amounts,
  pad,
  openValue,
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
    const facts: Record<string, number | string> = {}
    for (const [key, v] of Object.entries(choices.value ?? {})) if (v !== null) facts[key] = v
    for (const [tag, v] of Object.entries(amounts.value)) if (v !== null) facts[`${tag}:${specOf.value.get(tag)!.unit}`] = v
    const json = { note: note.value, tags: tags.value ?? [], facts, attachments: attachments.value.map((a) => a.id) }
    const res = props.event
      ? await api.events[':id'].$put({
          param: { id: String(props.event.id) },
          json: { ...json, eventAt: Math.floor((happenedAt.value ?? Date.now()) / 1000) },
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
        amounts: { ...amounts.value },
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
          <div v-if="!gone" class="sheet-list min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-3">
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
          <footer class="shrink-0 border-t border-zinc-200 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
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
            <div v-else-if="editor.kind === 'tags'" class="px-4 pb-2">
              <TagPicker
                ref="picker"
                :card-id="card.id"
                :editing="editing"
                :model-value="tags"
                :values="inputs?.values ?? []"
                :amounts="amounts"
                @update:model-value="onTags"
              />
              <button class="mt-4 h-12 w-full rounded-xl bg-zinc-100 font-semibold" @click="picker?.addGroup()">{{ t('sheet.addGroup') }}</button>
            </div>
            <ValuePad
              v-else-if="editor.kind === 'value' && pad && specOf.get(pad)"
              :label="pad"
              :unit="specOf.get(pad)!.unit"
              :decimals="specOf.get(pad)!.decimals"
              :value="padValue"
              :candidates="specOf.get(pad)!.candidates"
              :fallback="specOf.get(pad)!.default"
              :row="specOf.get(pad)!.pad ? PAD_ROW_COMPONENTS[specOf.get(pad)!.pad!] : undefined"
              skippable
              removable
              @done="padDone"
              @remove="padRemove"
              @cancel="askClose('cancel')"
            >
              <template #aside>
                <span class="text-xs text-zinc-500">{{ specOf.get(pad)!.unit }}</span>
              </template>
            </ValuePad>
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
