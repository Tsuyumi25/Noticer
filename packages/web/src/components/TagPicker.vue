<script setup lang="ts">
import { useQuery, useQueryClient } from '@tanstack/vue-query'
import type { CardTags } from 'server/tags'
import Sortable from 'sortablejs'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { api } from '../api.ts'
import { t } from '../i18n/index.ts'
import { PALETTE } from '../tagColors.ts'
import ItemChip from './ItemChip.vue'

const props = defineProps<{
  cardId: string
  editing: boolean
  modelValue: string[] | null
  /** Whether a tag carries a number, which makes it an item: a tap hands it to the number bar instead of toggling it. */
  isItem?: (tag: string) => boolean
  /** The small number under an item: what it carries when picked, else what it last carried, else nothing. */
  itemText?: (tag: string) => string
  /** The tag the number bar is on. */
  focus?: string | null
}>()
/**
 * `item`: an item was tapped; whoever holds the numbers picks it and puts it in hand. `clear`: its cross was, to take
 * it off. `hold`: a tag was pressed long, to choose the unit it carries its number in.
 */
const emit = defineEmits<{ 'update:modelValue': [tags: string[]]; item: [tag: string]; clear: [tag: string]; hold: [tag: string] }>()

type TagGroup = CardTags['groups'][number]

/** Container id of the tags outside any group; never a real group name. */
const UNGROUPED = '__ungrouped__'
/** Menu container of the card's own tag, which only takes a note here. */
const AUTO = '__auto__'

const queryClient = useQueryClient()
const { data } = useQuery({
  queryKey: computed(() => ['cardTags', props.cardId]),
  queryFn: async () => {
    const res = await api.cards[':cardId'].tags.$get({ param: { cardId: props.cardId } })
    if (!res.ok) throw new Error(`tags: ${res.status}`)
    return res.json()
  },
})

// Local copies so an edit shows at once; the server answer re-syncs them after each save.
const groups = ref<TagGroup[]>([])
const hidden = ref<string[]>([])
const defaults = ref<string[]>([])
const history = ref<string[]>([])
const notes = ref<Record<string, string>>({})
/** Tags typed in during this session that live in no group. */
const extra = ref<string[]>([])
const error = ref('')

watch(
  data,
  (d) => {
    if (!d) return
    groups.value = JSON.parse(JSON.stringify(d.groups)) as TagGroup[]
    hidden.value = [...d.hidden]
    defaults.value = [...d.defaults]
    history.value = [...d.ungrouped]
    notes.value = { ...d.notes }
    if (props.modelValue === null) emit('update:modelValue', [...d.defaults])
  },
  { immediate: true },
)

const selected = computed(() => new Set(props.modelValue ?? []))
const grouped = computed(() => new Set(groups.value.flatMap((g) => g.tags.map((t) => t.label))))

// Older settings also stored hidden tags as "group.label".
const isHidden = (label: string) => hidden.value.some((h) => h === label || h.endsWith(`.${label}`))
const shown = (label: string) => label !== data.value?.root && (props.editing || !isHidden(label))
/** The root the card attaches by itself; only edit mode lists it, to write what it means. */
const autoTags = computed(() => (data.value ? [data.value.root] : []))

/** Picking an item is the number bar's business; arranging it is editing as usual. */
const counts = (label: string) => !props.editing && (props.isItem?.(label) ?? false)

const visibleGroups = computed(() => groups.value.map((g) => ({ ...g, tags: g.tags.filter((t) => shown(t.label)) })))
const ungrouped = computed(() =>
  [...new Set([...history.value, ...extra.value])].filter((l) => !grouped.value.has(l) && shown(l)),
)

function labelsIn(container: string): string[] {
  if (container === UNGROUPED) return ungrouped.value
  return visibleGroups.value.find((g) => g.name === container)?.tags.map((t) => t.label) ?? []
}

// ---------- persistence ----------
async function saveGroups() {
  error.value = ''
  const root = data.value?.root
  if (!root) return
  const res = await api['tag-groups'][':root'].$put({ param: { root }, json: { groups: groups.value } })
  if (!res.ok) error.value = t('tags.saveGroupsFailed', { status: res.status })
  await queryClient.invalidateQueries({ queryKey: ['cardTags'] })
  // A tag that joins or leaves a card's groups changes the numbers its sheet offers and its rules may measure.
  await queryClient.invalidateQueries({ queryKey: ['cardInputs'] })
  await queryClient.invalidateQueries({ queryKey: ['config'] })
}

async function saveSettings() {
  error.value = ''
  const res = await api.cards[':cardId']['tag-settings'].$put({
    param: { cardId: props.cardId },
    json: { hiddenTags: hidden.value, defaultTags: defaults.value },
  })
  if (!res.ok) error.value = t('tags.saveSettingsFailed', { status: res.status })
  await queryClient.invalidateQueries({ queryKey: ['cardTags', props.cardId] })
}

// ---------- tag edits ----------
function takeTag(label: string): { label: string; emoji: string } {
  for (const g of groups.value) {
    const i = g.tags.findIndex((t) => t.label === label)
    if (i >= 0) return g.tags.splice(i, 1)[0]!
  }
  return { label, emoji: '' }
}

/** Places a tag in a container before the visible tag at `index`, or at the end. */
function placeTag(label: string, container: string, index?: number) {
  const tag = takeTag(label)
  if (container === UNGROUPED) {
    if (!history.value.includes(label) && !extra.value.includes(label)) extra.value.push(label)
    return
  }
  const group = groups.value.find((g) => g.name === container)!
  const before = index === undefined ? undefined : labelsIn(container).filter((l) => l !== label)[index]
  const at = before === undefined ? group.tags.length : group.tags.findIndex((t) => t.label === before)
  group.tags.splice(at, 0, tag)
}

function toggleDefault(label: string) {
  defaults.value = defaults.value.includes(label) ? defaults.value.filter((l) => l !== label) : [...defaults.value, label]
  saveSettings()
}

function toggleHidden(label: string) {
  hidden.value = isHidden(label)
    ? hidden.value.filter((h) => h !== label && !h.endsWith(`.${label}`))
    : [...hidden.value, label]
  saveSettings()
}

function moveGroup(index: number, delta: number) {
  const to = index + delta
  if (to < 0 || to >= groups.value.length) return
  const list = groups.value
  ;[list[index], list[to]] = [list[to]!, list[index]!]
  highlight(list[to]!.name)
  saveGroups()
}

const moving = ref<string | null>(null)
let movingTimer: ReturnType<typeof setTimeout> | undefined
function highlight(name: string) {
  moving.value = name
  clearTimeout(movingTimer)
  movingTimer = setTimeout(async () => {
    moving.value = null
    await nextTick()
    document.querySelector(`[data-group="${CSS.escape(name)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, 320)
}

// ---------- picking ----------
function toggle(label: string) {
  const next = new Set(selected.value)
  if (next.has(label)) next.delete(label)
  else next.add(label)
  emit('update:modelValue', [...next])
}

let justDragged = false
function onChipClick(label: string, container: string) {
  if (justDragged) return
  if (pressed) {
    pressed = false
    return
  }
  if (props.editing) menu.value = { label, container }
  else if (counts(label)) emit('item', label)
  else toggle(label)
}

// ---------- long press ----------
const PRESS_MS = 500
let press: { x: number; y: number; timer: ReturnType<typeof setTimeout> } | null = null
/** A long press just fired, so the click its release may still send is no tap. */
let pressed = false
function pressStart(label: string, e: PointerEvent) {
  pressed = false
  pressEnd()
  if (props.editing) return
  press = {
    x: e.clientX,
    y: e.clientY,
    timer: setTimeout(() => {
      press = null
      pressed = true
      emit('hold', label)
    }, PRESS_MS),
  }
}
function pressMove(e: PointerEvent) {
  if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 10) pressEnd()
}
function pressEnd() {
  if (press) clearTimeout(press.timer)
  press = null
}

// ---------- sheets ----------
const menu = ref<{ label: string; container: string } | null>(null)
const moveTarget = ref<string | null>(null)
const prompt = ref<{ title: string; value: string; submit: (v: string) => string | undefined } | null>(null)
const promptError = ref('')

function openPrompt(title: string, value: string, submit: (v: string) => string | undefined) {
  promptError.value = ''
  prompt.value = { title, value, submit }
}

function confirmPrompt() {
  const p = prompt.value
  if (!p) return
  const value = p.value.trim()
  if (!value) return
  const problem = p.submit(value)
  if (problem) promptError.value = problem
  else prompt.value = null
}

function addGroup() {
  openPrompt(t('tags.newGroup'), '', (name) => {
    if (groups.value.some((g) => g.name === name)) return t('tags.groupExists')
    groups.value.push({ name, color: PALETTE[groups.value.length % PALETTE.length]!, tags: [] })
    saveGroups()
  })
}

function addCustom(container: string) {
  openPrompt(container === UNGROUPED ? t('tags.newTagOnce') : t('tags.newTagIn', { group: container }), '', (label) => {
    const exists = grouped.value.has(label) || history.value.includes(label) || extra.value.includes(label)
    if (!exists) {
      if (container === UNGROUPED) extra.value.push(label)
      else {
        groups.value.find((g) => g.name === container)!.tags.push({ label, emoji: '' })
        saveGroups()
      }
    }
    if (props.editing || selected.value.has(label)) return
    if (counts(label)) emit('item', label)
    else toggle(label)
  })
}

function changeEmoji(label: string) {
  const tag = groups.value.flatMap((g) => g.tags).find((t) => t.label === label)
  if (!tag) return
  openPrompt(t('tags.emojiFor', { tag: label }), tag.emoji, (emoji) => {
    tag.emoji = emoji
    saveGroups()
  })
}

function moveTo(container: string) {
  const label = moveTarget.value
  moveTarget.value = null
  if (!label) return
  placeTag(label, container)
  saveGroups()
}

// ---------- notes ----------
const noteSheet = ref<{ tag: string; text: string } | null>(null)

async function saveNote() {
  const sheet = noteSheet.value
  if (!sheet) return
  noteSheet.value = null
  error.value = ''
  const text = sheet.text.trim()
  if (text === '') delete notes.value[sheet.tag]
  else notes.value[sheet.tag] = text
  // Every card that can show this tag shows the same note.
  const res = await api['tag-notes'][':tag'].$put({ param: { tag: sheet.tag }, json: { note: text } })
  if (!res.ok) error.value = t('tags.saveNoteFailed', { status: res.status })
  await queryClient.invalidateQueries({ queryKey: ['cardTags'] })
}

defineExpose({ addGroup })

const vFocus = { mounted: (el: HTMLElement) => el.focus() }

// ---------- drag (tags only; groups move with the arrows) ----------
const root = ref<HTMLElement | null>(null)
let sortables: Sortable[] = []

function destroySortables() {
  for (const s of sortables) s.destroy()
  sortables = []
}

watch(
  () => [props.editing, JSON.stringify(visibleGroups.value), ungrouped.value.join('\n')],
  async () => {
    destroySortables()
    if (!props.editing) return
    await nextTick()
    for (const el of root.value?.querySelectorAll<HTMLElement>('[data-container]') ?? []) {
      sortables.push(
        Sortable.create(el, {
          group: 'tags',
          draggable: '[data-tag]',
          animation: 150,
          delay: 400,
          delayOnTouchOnly: true,
          touchStartThreshold: 5,
          ghostClass: 'tag-ghost',
          chosenClass: 'tag-chosen',
          onEnd(e) {
            // Put the DOM back and let Vue render the new order from data.
            e.item.remove()
            e.from.insertBefore(e.item, e.from.children[e.oldIndex!] ?? null)
            justDragged = true
            setTimeout(() => (justDragged = false))
            const from = e.from.dataset.container!
            const to = e.to.dataset.container!
            const label = labelsIn(from)[e.oldDraggableIndex!]
            if (!label || (from === to && e.oldDraggableIndex === e.newDraggableIndex)) return
            placeTag(label, to, e.newDraggableIndex)
            saveGroups()
          },
        }),
      )
    }
  },
  { flush: 'post', immediate: true },
)

onBeforeUnmount(() => {
  destroySortables()
  clearTimeout(movingTimer)
  pressEnd()
})
</script>

<template>
  <div ref="root" class="picker" :class="{ editing }">
    <p v-if="error" class="mb-2 text-sm text-red-600">{{ error }}</p>
    <section v-if="editing && autoTags.length" class="group">
      <div class="ghead"><h4 class="gtitle" style="border-left-color: var(--color-gray-400)">{{ t('tags.auto') }}</h4></div>
      <div class="chips">
        <button v-for="label in autoTags" :key="label" class="chip" @click="menu = { label, container: AUTO }">{{ label }}</button>
      </div>
    </section>
    <TransitionGroup tag="div" move-class="group-move">
      <section
        v-for="(g, gi) in visibleGroups"
        :key="g.name"
        :data-group="g.name"
        class="group"
        :class="{ moving: moving === g.name }"
      >
        <div class="ghead">
          <h4 class="gtitle" :style="{ borderLeftColor: g.color }">{{ g.name }}</h4>
          <template v-if="editing">
            <button class="gbtn" :disabled="gi === 0" :aria-label="t('tags.moveUp')" @click="moveGroup(gi, -1)">↑</button>
            <button class="gbtn" :disabled="gi === visibleGroups.length - 1" :aria-label="t('tags.moveDown')" @click="moveGroup(gi, 1)">↓</button>
          </template>
        </div>
        <div class="chips" :data-container="g.name">
          <template v-for="item in g.tags" :key="item.label">
            <ItemChip
              v-if="counts(item.label)"
              :label="item.label"
              :emoji="item.emoji"
              :picked="selected.has(item.label)"
              :held="focus === item.label"
              :text="itemText?.(item.label) ?? ''"
              @tap="onChipClick(item.label, g.name)"
              @clear="emit('clear', item.label)"
              @pointerdown="pressStart(item.label, $event)"
              @pointermove="pressMove"
              @pointerup="pressEnd"
              @pointercancel="pressEnd"
              @contextmenu.prevent
            />
            <button
              v-else
              class="chip"
              :class="editing ? { on: defaults.includes(item.label), hid: isHidden(item.label) } : { on: selected.has(item.label), held: focus === item.label }"
              :data-tag="item.label"
              @click="onChipClick(item.label, g.name)"
              @pointerdown="pressStart(item.label, $event)"
              @pointermove="pressMove"
              @pointerup="pressEnd"
              @pointercancel="pressEnd"
              @contextmenu="!editing && $event.preventDefault()"
            >
              <span v-if="item.emoji" class="emoji">{{ item.emoji }}</span>{{ item.label }}
            </button>
          </template>
          <button class="chip add" @click="addCustom(g.name)">{{ t('tags.custom') }}</button>
        </div>
      </section>
    </TransitionGroup>
    <section class="group">
      <div class="ghead"><h4 class="gtitle" style="border-left-color: var(--color-gray-400)">{{ t('tags.ungrouped') }}</h4></div>
      <div class="chips" :data-container="UNGROUPED">
        <template v-for="label in ungrouped" :key="label">
          <ItemChip
            v-if="counts(label)"
            :label="label"
            :picked="selected.has(label)"
            :held="focus === label"
            :text="itemText?.(label) ?? ''"
            @tap="onChipClick(label, UNGROUPED)"
            @clear="emit('clear', label)"
            @pointerdown="pressStart(label, $event)"
            @pointermove="pressMove"
            @pointerup="pressEnd"
            @pointercancel="pressEnd"
            @contextmenu.prevent
          />
          <button
            v-else
            class="chip"
            :class="editing ? { on: defaults.includes(label), hid: isHidden(label) } : { on: selected.has(label), held: focus === label }"
            :data-tag="label"
            @click="onChipClick(label, UNGROUPED)"
            @pointerdown="pressStart(label, $event)"
            @pointermove="pressMove"
            @pointerup="pressEnd"
            @pointercancel="pressEnd"
            @contextmenu="!editing && $event.preventDefault()"
          >
            {{ label }}
          </button>
        </template>
        <button v-if="!editing" class="chip add" @click="addCustom(UNGROUPED)">{{ t('tags.custom') }}</button>
      </div>
    </section>

    <Teleport to="body">
      <div v-if="menu" class="layer" @click.self="menu = null">
        <div class="bs">
          <p class="bs-title">{{ t('common.quoted', { text: menu.label }) }}</p>
          <p v-if="notes[menu.label]" class="mb-2 text-sm whitespace-pre-line text-zinc-500">{{ notes[menu.label] }}</p>
          <template v-if="menu.container !== AUTO">
            <button class="item" @click="toggleDefault(menu.label); menu = null">{{ defaults.includes(menu.label) ? t('tags.unsetDefault') : t('tags.setDefault') }}</button>
            <button v-if="menu.container !== UNGROUPED" class="item" @click="changeEmoji(menu.label); menu = null">{{ t('tags.changeEmoji') }}</button>
            <button class="item" @click="moveTarget = menu.label; menu = null">{{ t('tags.moveTo') }}</button>
            <button class="item" @click="toggleHidden(menu.label); menu = null">{{ isHidden(menu.label) ? t('tags.unhide') : t('tags.hide') }}</button>
          </template>
          <button class="item" @click="noteSheet = { tag: menu.label, text: notes[menu.label] ?? '' }; menu = null">{{ t('tags.note') }}</button>
          <button class="close" @click="menu = null">{{ t('common.cancel') }}</button>
        </div>
      </div>
      <div v-if="noteSheet" class="layer" @click.self="noteSheet = null">
        <form class="bs" @submit.prevent="saveNote">
          <p class="bs-title">{{ t('tags.noteFor', { tag: noteSheet.tag }) }}</p>
          <textarea v-model="noteSheet.text" v-focus rows="5" class="note-input" />
          <button type="submit" class="close primary">{{ t('common.ok') }}</button>
          <button type="button" class="close" @click="noteSheet = null">{{ t('common.cancel') }}</button>
        </form>
      </div>
      <div v-if="moveTarget" class="layer" @click.self="moveTarget = null">
        <div class="bs">
          <p class="bs-title">{{ t('tags.moveTitle', { tag: moveTarget }) }}</p>
          <button v-for="g in groups" :key="g.name" class="item" @click="moveTo(g.name)">
            <span class="gtitle" :style="{ borderLeftColor: g.color }">{{ g.name }}</span>
          </button>
          <button class="item" @click="moveTo(UNGROUPED)">
            <span class="gtitle" style="border-left-color: var(--color-gray-400)">{{ t('tags.ungrouped') }}</span>
          </button>
          <button class="close" @click="moveTarget = null">{{ t('common.cancel') }}</button>
        </div>
      </div>
      <div v-if="prompt" class="layer" @click.self="prompt = null">
        <form class="bs" @submit.prevent="confirmPrompt">
          <p class="bs-title">{{ prompt.title }}</p>
          <input v-model="prompt.value" v-focus class="input" />
          <p v-if="promptError" class="mt-1 text-sm text-red-600">{{ promptError }}</p>
          <button type="submit" class="close primary">{{ t('common.ok') }}</button>
          <button type="button" class="close" @click="prompt = null">{{ t('common.cancel') }}</button>
        </form>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.group {
  position: relative;
  margin-top: 12px;
  background: var(--color-white);
}
/* Lying open on the record screen's grey block rather than in its own sheet. */
.picker.flat .group {
  margin-top: 4px;
  margin-bottom: 10px;
  background: none;
}
.group.moving {
  z-index: 1;
  border-radius: 10px;
  box-shadow:
    0 0 0 6px white,
    0 10px 24px 6px rgb(15 23 42 / 0.16);
}
.group-move {
  transition: transform 300ms cubic-bezier(0.2, 0.8, 0.2, 1);
}
.ghead {
  display: flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  margin-bottom: 8px;
}
.gtitle {
  flex: 1;
  margin: 0;
  padding-left: 8px;
  border-left: 3px solid;
  font-size: 0.9rem;
  font-weight: 600;
}
.gbtn {
  position: relative;
  min-width: 36px;
  height: 36px;
  border: 1px solid var(--color-gray-200);
  border-radius: 8px;
  background: var(--color-white);
  color: var(--color-gray-700);
}
.gbtn::after {
  content: '';
  position: absolute;
  inset: -4px;
}
.gbtn:disabled {
  opacity: 0.35;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  min-height: 36px;
}
.chip {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 8px 12px;
  border: 2px solid var(--color-gray-200);
  border-radius: 12px;
  background: var(--color-white);
  color: var(--color-gray-700);
  font-size: 0.9rem;
  font-weight: 500;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
/* Stretch the touch target to 44px without changing the old look. */
.chip::after {
  content: '';
  position: absolute;
  inset: -4px 0;
}
.chip .emoji {
  font-size: 1.2rem;
  line-height: 1;
}
.chip.on {
  border-color: var(--color-brand);
  background: var(--color-brand);
  color: var(--color-white);
}
/* The tag whose unit is being chosen; a ring outside the border, so the chip keeps its size. */
.chip.held {
  box-shadow:
    0 0 0 2px var(--color-white),
    0 0 0 4px var(--color-indigo-800);
}
.chip.hid {
  border-style: dashed;
  opacity: 0.5;
}
.chip.add {
  border-style: dashed;
  color: var(--color-gray-500);
}
.tag-ghost {
  opacity: 0.35;
}
.tag-chosen {
  box-shadow: 0 4px 14px rgb(0 0 0 / 0.18);
}
.layer {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: flex-end;
  background: rgb(0 0 0 / 0.4);
}
.bs {
  width: 100%;
  max-height: 80%;
  overflow-y: auto;
  padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
  border-radius: 16px 16px 0 0;
  background: var(--color-white);
}
.bs-title {
  margin-bottom: 8px;
  font-weight: 600;
}
.item {
  display: flex;
  align-items: center;
  width: 100%;
  min-height: 48px;
  border-bottom: 1px solid var(--color-slate-100);
  font-size: 16px;
  text-align: left;
}
.close {
  width: 100%;
  height: 48px;
  margin-top: 8px;
  border-radius: 12px;
  background: var(--color-zinc-100);
  font-size: 16px;
  font-weight: 600;
}
.close.primary {
  background: var(--color-indigo-600);
  color: var(--color-white);
}
.note-input {
  width: 100%;
  padding: 10px 12px;
  border: 1px solid var(--color-zinc-300);
  border-radius: 10px;
  font-size: 16px;
  resize: none;
}
.input {
  width: 100%;
  height: 44px;
  padding: 0 12px;
  border: 1px solid var(--color-zinc-300);
  border-radius: 10px;
  font-size: 16px;
}
</style>
