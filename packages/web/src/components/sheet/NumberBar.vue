<script setup lang="ts">
import { Keyboard, Minus, Plus } from 'lucide-vue-next'
import { computed } from 'vue'
import { locale, t } from '../../i18n/index.ts'

/** How the number in hand is kept, and the amounts worth one tap. */
export interface BarItem {
  unit: string
  decimals: number
  step: number
  candidates: number[]
}

/** The units a tag may go into, the one it is in, and why the last choice did not take. */
export interface BarChoice {
  units: string[]
  current: string | null
  error: string
}

/**
 * The number of the item in hand, fixed above the record screen's buttons: large in the middle between the keys that
 * step it, its usual amounts below. Choosing a tag's unit takes the same room, so nothing around it moves.
 */
const props = defineProps<{
  /** What the number belongs to: the item in hand, or the card itself. */
  label: string
  item: BarItem | null
  value: number | null
  /** Set while a tag is choosing its unit, in place of the number. */
  choice: BarChoice | null
}>()
const emit = defineEmits<{ set: [value: number]; keypad: []; unit: []; choose: [unit: string | null]; create: []; back: [] }>()

const format = (v: number) =>
  new Intl.NumberFormat(locale.value, { minimumFractionDigits: props.item?.decimals ?? 0, maximumFractionDigits: props.item?.decimals ?? 0 }).format(v)
const places = computed(() => Array.from({ length: 4 }, (_, i) => props.item?.candidates[i] ?? null))

/** A blank number starts from its usual amount; after that each key moves it by the unit's step. */
function nudge(sign: 1 | -1) {
  const item = props.item
  if (!item) return
  if (props.value === null) {
    emit('set', item.candidates[0] ?? (sign > 0 ? item.step : 0))
    return
  }
  emit('set', Math.max(0, Number((props.value + sign * item.step).toFixed(item.decimals))))
}
</script>

<template>
  <div class="nbar">
    <template v-if="choice">
      <div class="line choose">
        <span class="iname" :class="{ err: choice.error }">{{ choice.error || t('units.choose', { tag: label }) }}</span>
        <div class="units">
          <button v-for="u in choice.units" :key="u" class="unit" :class="{ on: u === choice.current }" @click="u !== choice.current && emit('choose', u)">{{ u }}</button>
        </div>
      </div>
      <div class="cands actions">
        <button class="cand" @click="emit('create')">{{ t('units.new') }}</button>
        <button v-if="choice.current !== null" class="cand" @click="emit('choose', null)">{{ t('units.none') }}</button>
        <button class="cand" @click="emit('back')">{{ t('common.cancel') }}</button>
      </div>
    </template>
    <template v-else-if="item">
      <div class="line">
        <button class="step" :aria-label="t('items.less')" @click="nudge(-1)"><Minus :size="24" /></button>
        <div class="mid" :class="{ idle: value === null }">
          <span class="iname">{{ label }}</span>
          <span class="val">
            {{ value === null ? '—' : format(value) }}<button class="u" @click="emit('unit')">{{ item.unit }}</button>
          </span>
        </div>
        <button class="step" :aria-label="t('items.more')" @click="nudge(1)"><Plus :size="24" /></button>
      </div>
      <div class="cands">
        <button v-for="(c, i) in places" :key="i" class="cand" :class="{ on: c !== null && c === value }" :disabled="c === null" @click="c !== null && emit('set', c)">
          {{ c === null ? '' : format(c) }}
        </button>
        <button class="cand kbd" :aria-label="t('items.keypad')" @click="emit('keypad')"><Keyboard :size="18" /></button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.nbar {
  padding: 10px 16px;
}
.line {
  display: grid;
  grid-template-columns: 64px minmax(0, 1fr) 64px;
  align-items: center;
  gap: 6px;
  height: 64px;
}
.line.choose {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  justify-content: space-between;
}
.step,
.cand,
.unit {
  border-radius: 12px;
  background: var(--color-zinc-100);
  font-variant-numeric: tabular-nums;
}
.step {
  display: grid;
  height: 64px;
  place-items: center;
  color: var(--color-indigo-700);
}
.mid {
  display: flex;
  overflow: hidden;
  height: 64px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}
.iname {
  max-width: 100%;
  overflow: hidden;
  color: var(--color-zinc-500);
  font-size: 13px;
  line-height: 18px;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.iname.err {
  color: var(--color-red-600);
}
.val {
  display: flex;
  height: 36px;
  align-items: baseline;
  color: var(--color-indigo-700);
  font-size: 30px;
  font-weight: 700;
  line-height: 36px;
  white-space: nowrap;
}
.mid.idle .val {
  color: var(--color-zinc-400);
}
/* The unit is where choosing another one starts. */
.val .u {
  position: relative;
  margin-left: 4px;
  color: var(--color-zinc-500);
  font-size: 15px;
  font-weight: 500;
  text-decoration: underline dotted;
}
.val .u::after {
  content: '';
  position: absolute;
  inset: -14px -10px;
}
/* However many units there are, they scroll sideways in one line. */
.units {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;
}
.unit {
  flex-shrink: 0;
  min-width: 44px;
  height: 44px;
  padding: 0 14px;
  font-size: 15px;
}
.unit.on,
.cand.on {
  background: var(--color-indigo-50);
  box-shadow: inset 0 0 0 2px var(--color-indigo-300);
  color: var(--color-indigo-800);
}
.cands {
  display: grid;
  grid-template-columns: repeat(4, 1fr) 52px;
  gap: 6px;
  margin-top: 6px;
}
.cands.actions {
  grid-template-columns: none;
  grid-auto-columns: 1fr;
  grid-auto-flow: column;
}
.cand {
  height: 44px;
  font-size: 15px;
}
.kbd {
  display: grid;
  place-items: center;
  color: var(--color-indigo-700);
}
button:disabled {
  opacity: 0.4;
}
</style>
