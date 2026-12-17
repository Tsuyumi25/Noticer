<script setup lang="ts">
import { computed, ref, type Component } from 'vue'
import { t } from '../i18n/index.ts'

/**
 * A keypad for one number, under whatever header holds it.
 * `label` titles it when nothing around it does; `candidates` are one-tap amounts; `row` replaces them with a card's
 * own row; `aside` slots in beside the label.
 */
const props = defineProps<{
  label?: string
  unit: string
  decimals: number
  value: number | null
  candidates: number[]
  fallback?: number | null
  row?: Component
  /** Offer a key that saves no number at all. */
  skippable?: boolean
  /** Show 5 rather than 5.0 when the decimals are only there to allow a half. */
  trim?: boolean
  /** Offer a key that drops the number and what carries it. */
  removable?: boolean
}>()
const emit = defineEmits<{ done: [value: number | null]; remove: []; cancel: [] }>()

const base = ref(props.value)
/** Digits typed since the pad opened; null until the first key. */
const typed = ref<string | null>(null)

const format = (v: number) => (props.trim ? String(Number(v.toFixed(props.decimals))) : v.toFixed(props.decimals))
const current = computed(() => (typed.value !== null ? (typed.value === '' ? null : Number(typed.value)) : base.value))
const shown = computed(() => typed.value ?? (base.value === null ? '' : format(base.value)))
defineExpose({ current })

function key(d: string) {
  const s = typed.value ?? ''
  if (d === '.' && (props.decimals === 0 || s.includes('.'))) return
  const next = (s === '' && d === '.' ? '0' : s) + d
  const dot = next.indexOf('.')
  if (dot >= 0 && next.length - dot - 1 > props.decimals) return
  if (next.replace('.', '').length <= 7) typed.value = next
}

function backspace() {
  typed.value = (typed.value ?? shown.value).slice(0, -1)
}

function setBase(v: number) {
  base.value = v
  typed.value = null
}
</script>

<template>
  <div class="shrink-0 bg-white px-4 pt-2">
    <div v-if="label || $slots.aside" class="flex min-h-7 items-center justify-between">
      <span class="font-semibold">{{ label }}</span>
      <slot name="aside" />
    </div>
    <div class="text-center text-[34px] leading-tight font-bold tabular-nums" :class="shown === '' ? 'text-zinc-300' : 'text-indigo-700'">
      {{ shown === '' ? '—' : shown }}<span class="ml-1 text-base font-medium text-zinc-500">{{ unit }}</span>
    </div>
    <div v-if="row" class="row">
      <component :is="row" :value="current" :fallback="fallback ?? null" :decimals="decimals" @set="setBase" />
    </div>
    <div v-else-if="candidates.length" class="row">
      <button v-for="c in candidates" :key="c" class="fine" :class="{ on: typed === null && base === c }" @click="emit('done', c)">{{ format(c) }}</button>
    </div>
    <div class="keys">
      <button v-for="n in [1, 2, 3]" :key="n" @click="key(String(n))">{{ n }}</button>
      <button class="op" @click="typed = ''">AC</button>
      <button v-for="n in [4, 5, 6]" :key="n" @click="key(String(n))">{{ n }}</button>
      <button class="op" @click="backspace">⌫</button>
      <button v-for="n in [7, 8, 9]" :key="n" @click="key(String(n))">{{ n }}</button>
      <button v-if="skippable" class="op" @click="emit('done', null)">{{ t('pad.skip') }}</button>
      <span v-else />
      <button :disabled="decimals === 0" class="disabled:opacity-30" @click="key('.')">.</button>
      <button @click="key('0')">0</button>
      <button @click="key('00')">00</button>
      <button v-if="removable" class="op text-red-600" @click="emit('remove')">{{ t('pad.remove') }}</button>
      <span v-else />
    </div>
    <div class="grid grid-cols-2 gap-3 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
      <button class="h-12 rounded-xl bg-zinc-100 font-semibold" @click="emit('cancel')">{{ t('common.cancel') }}</button>
      <button class="h-12 rounded-xl bg-indigo-600 font-semibold text-white" @click="emit('done', current)">{{ t('common.ok') }}</button>
    </div>
  </div>
</template>

<style scoped>
.row {
  display: flex;
  gap: 8px;
  margin: 4px 0 8px;
}
.row :deep(.fine) {
  flex: 1;
  height: 44px;
  border: 1px solid var(--color-gray-200);
  border-radius: 10px;
  background: var(--color-slate-50);
  font-size: 15px;
  font-variant-numeric: tabular-nums;
}
.row :deep(.fine.on) {
  border-color: var(--color-indigo-300);
  background: var(--color-indigo-50);
  color: var(--color-indigo-800);
  font-weight: 600;
}
.keys {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  grid-auto-rows: 46px;
  gap: 8px;
}
.keys button {
  border-radius: 12px;
  background: var(--color-zinc-100);
  font-size: 22px;
}
.keys .op {
  background: var(--color-indigo-100);
  color: var(--color-indigo-800);
  font-size: 17px;
}
.keys .op.text-red-600 {
  color: var(--color-red-600);
}
</style>
