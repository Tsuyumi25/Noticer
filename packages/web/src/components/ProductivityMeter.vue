<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query'
import type { ProductivityDay } from 'server/productivity'
import { bandOf, defaultProductivity, PRODUCTIVITY_CARD } from 'server/productivity'
import { computed, ref } from 'vue'
import { t } from '../i18n/index.ts'
import { configQuery } from '../queries.ts'
import { tagColors } from '../tagColors.ts'

/** The day's cells: earlier entries in their tag colours, then the ones being picked; a tap or drag fills up to the cell under the finger. */
const props = defineProps<{ day: ProductivityDay; modelValue: number; tags: string[] }>()
const emit = defineEmits<{ 'update:modelValue': [cells: number]; denom: [denom: number] }>()

const COLS = 10
const PLAIN = 'var(--color-indigo-400)'
const BAND = { blue: 'var(--color-blue-600)', good: 'var(--color-green-600)', purple: 'var(--color-purple-600)' } as const

const { data: config } = useQuery(configQuery)
const colors = computed(() => (config.value ? tagColors(config.value) : new Map<string, string>()))
const colorOf = (tags: string[]) => tags.map((tag) => colors.value.get(tag)).find(Boolean) ?? PLAIN
const settings = computed(() => config.value?.cards.find((c) => c.id === PRODUCTIVITY_CARD)?.productivity ?? defaultProductivity)

const total = computed(() => props.day.used + props.modelValue)
const percent = computed(() => Math.round((total.value / props.day.denom) * 100))
const percentColor = computed(() => {
  const state = bandOf(percent.value, settings.value)
  return state === 'good' || state === 'purple' ? BAND[state] : BAND.blue
})

type Cell = { seq: number; kind: 'filled' | 'pending' | 'empty'; color?: string }
const cells = computed(() => {
  const list: Cell[] = []
  for (const e of props.day.entries) {
    const color = colorOf(e.tags)
    for (let i = 0; i < e.cells; i++) list.push({ seq: list.length, kind: 'filled', color })
  }
  const color = colorOf(props.tags)
  for (let i = 0; i < props.modelValue; i++) list.push({ seq: list.length, kind: 'pending', color })
  // Past the denominator there is always one more row to reach into.
  const shown = total.value < props.day.denom ? props.day.denom : props.day.denom + Math.ceil((total.value - props.day.denom + 1) / COLS) * COLS
  while (list.length < shown) list.push({ seq: list.length, kind: 'empty' })
  return { inside: list.slice(0, props.day.denom), over: list.slice(props.day.denom) }
})
const extra = computed(() => Math.max(0, total.value - props.day.denom))

const grid = ref<HTMLElement | null>(null)
let pressed: { before: number; moved: boolean } | null = null
function seqAt(e: PointerEvent): number | null {
  const el = document.elementFromPoint(e.clientX, e.clientY)
  const seq = el instanceof HTMLElement ? el.dataset.seq : undefined
  return seq === undefined ? null : Number(seq)
}
const reach = (seq: number) => Math.max(0, seq + 1 - props.day.used)
function down(e: PointerEvent) {
  const seq = seqAt(e)
  if (seq === null) return
  grid.value?.setPointerCapture(e.pointerId)
  pressed = { before: props.modelValue, moved: false }
  emit('update:modelValue', reach(seq))
}
function move(e: PointerEvent) {
  if (!pressed) return
  const seq = seqAt(e)
  if (seq === null || reach(seq) === props.modelValue) return
  pressed.moved = true
  emit('update:modelValue', reach(seq))
}
function up() {
  // Tapping the last picked cell again takes the pick back.
  if (pressed && !pressed.moved && pressed.before === props.modelValue && props.modelValue > 0) emit('update:modelValue', 0)
  pressed = null
}

const denomOpen = ref(false)
const STEPS = [-5, -1, 1, 5]
</script>

<template>
  <section class="mt-4 rounded-2xl border border-zinc-200 p-3">
    <div class="mb-2.5 flex min-h-8 items-center justify-between">
      <div class="flex items-baseline gap-1 font-mono text-[15px] text-zinc-600">
        <b class="text-xl text-zinc-900">{{ day.used }}</b>
        <span v-if="modelValue" class="font-bold text-indigo-700">+{{ modelValue }}</span>
        <button
          class="min-h-8 rounded-lg bg-zinc-100 px-1.5 text-zinc-900"
          :aria-label="t('productivity.changeDenom')"
          :aria-expanded="denomOpen"
          @click="denomOpen = !denomOpen"
        >
          / {{ day.denom }}
        </button>
      </div>
      <span class="font-mono text-xl font-bold" :style="{ color: percentColor }">{{ percent }}%</span>
    </div>
    <div ref="grid" data-cells class="cells" role="group" :aria-label="t('productivity.grid')" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up">
      <div class="grid10">
        <span v-for="c in cells.inside" :key="c.seq" class="cell" :class="c.kind" :data-seq="c.seq" :style="c.color ? { '--c': c.color } : undefined" />
      </div>
      <template v-if="cells.over.length">
        <div class="overline"><span>🔥{{ extra ? ` +${extra}` : '' }}</span></div>
        <div class="grid10">
          <span v-for="c in cells.over" :key="c.seq" class="cell over" :class="c.kind" :data-seq="c.seq" :style="c.color ? { '--c': c.color } : undefined" />
        </div>
      </template>
    </div>
    <div v-if="denomOpen" class="mt-2.5 flex items-center gap-1.5 border-t border-dashed border-zinc-200 pt-2.5">
      <span class="text-sm text-zinc-500">{{ t('productivity.todayDenom') }}</span>
      <template v-for="(step, i) in STEPS" :key="step">
        <span v-if="i === 2" class="flex-1 text-center font-mono text-lg font-bold">{{ day.denom }}</span>
        <button
          class="h-11 min-w-11 rounded-xl bg-zinc-100 font-semibold tabular-nums disabled:opacity-40"
          :disabled="day.denom + step < 1 || day.denom + step > 999"
          @click="emit('denom', day.denom + step)"
        >
          {{ step > 0 ? `+${step}` : `−${-step}` }}
        </button>
      </template>
    </div>
  </section>
</template>

<style scoped>
.cells {
  display: flex;
  flex-direction: column;
  gap: 6px;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
}
.grid10 {
  display: grid;
  grid-template-columns: repeat(10, 1fr);
  gap: 4px;
}
.cell {
  aspect-ratio: 1;
  border-radius: 4px;
  background: var(--color-zinc-100);
  box-shadow: inset 0 0 0 1px var(--color-zinc-200);
}
.cell.filled {
  background: var(--c);
  box-shadow: none;
}
.cell.pending {
  background: color-mix(in oklab, var(--c) 40%, white);
  box-shadow: inset 0 0 0 2px var(--c);
}
.cell.over.empty {
  background: transparent;
  box-shadow: none;
  border: 1px dashed color-mix(in oklab, var(--color-orange-500) 45%, white);
}
.cell.over.filled {
  box-shadow: inset 0 0 0 2px var(--color-orange-500);
}
.overline {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--color-orange-500);
  font-size: 12px;
  font-weight: 700;
}
.overline::after {
  content: '';
  flex: 1;
  border-top: 1px dashed color-mix(in oklab, var(--color-orange-500) 60%, white);
}
</style>
