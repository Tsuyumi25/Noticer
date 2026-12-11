<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query'
import type { Productivity } from 'server/config'
import { PRODUCTIVITY_CARD } from 'server/productivity'
import { computed } from 'vue'
import { t, type MessageKey } from '../i18n/index.ts'
import { dashboardQuery } from '../queries.ts'
import ProductivityCard from './ProductivityCard.vue'
import SwitchRow from './rules/SwitchRow.vue'

const settings = defineModel<Productivity>({ required: true })

const { data: dashboard } = useQuery(dashboardQuery)
const card = computed(() => dashboard.value?.productivity ?? undefined)

const CUTS: { value: Productivity['dayCut']; label: MessageKey; emoji: string }[] = [
  { value: 'midnight', label: 'productivity.midnight', emoji: '🕛' },
  { value: 'wake', label: 'productivity.wake', emoji: '🌙' },
]
type Field = 'denom' | 'green' | 'purple'
const STEPPERS: { key: Field; label: MessageKey; swatch?: string; unit?: string }[] = [
  { key: 'green', label: 'productivity.green', swatch: '#22c55e', unit: '%' },
  { key: 'purple', label: 'productivity.purple', swatch: '#a855f7', unit: '%' },
]
const bounds = (key: Field): [number, number] =>
  key === 'green' ? [0, settings.value.purple] : key === 'purple' ? [settings.value.green, 999] : [1, 999]
function step(key: Field, by: number) {
  const [lo, hi] = bounds(key)
  settings.value = { ...settings.value, [key]: Math.min(hi, Math.max(lo, settings.value[key] + by)) }
}

/** The colour band from 0 to 150%, or further when purple starts above it. */
const band = computed(() => {
  const max = Math.max(150, settings.value.purple + 20)
  const at = (p: number) => `${(p / max) * 100}%`
  return { green: at(settings.value.green), greenWidth: at(settings.value.purple - settings.value.green), max }
})
</script>

<template>
  <section class="mx-4 mt-4">
    <h3 class="mb-1.5 px-1 text-sm text-zinc-500">{{ t('productivity.dayCut') }}</h3>
    <div class="grid grid-cols-2 gap-2">
      <button
        v-for="c in CUTS"
        :key="c.value"
        class="flex min-h-12 items-center justify-center gap-1.5 rounded-xl border text-sm"
        :class="settings.dayCut === c.value ? 'border-indigo-400 bg-indigo-50 font-semibold text-indigo-800' : 'border-zinc-200 bg-white text-zinc-500'"
        :aria-pressed="settings.dayCut === c.value"
        @click="settings = { ...settings, dayCut: c.value }"
      >
        <span>{{ c.emoji }}</span>{{ t(c.label) }}
      </button>
    </div>
  </section>

  <section class="mx-4 mt-4">
    <h3 class="mb-1.5 px-1 text-sm text-zinc-500">{{ t('productivity.denom') }}</h3>
    <div class="flex items-center gap-2 rounded-xl border border-zinc-200 bg-white p-2">
      <button class="h-11 min-w-12 rounded-xl bg-zinc-100 font-semibold" :disabled="settings.denom <= 1" @click="step('denom', -5)">−5</button>
      <span class="flex-1 text-center font-mono text-lg font-bold">{{ settings.denom }}</span>
      <button class="h-11 min-w-12 rounded-xl bg-zinc-100 font-semibold" :disabled="settings.denom >= 999" @click="step('denom', 5)">+5</button>
    </div>
  </section>

  <section class="mx-4 mt-4">
    <h3 class="mb-1.5 px-1 text-sm text-zinc-500">{{ t('productivity.colors') }}</h3>
    <div class="overflow-hidden rounded-xl border border-zinc-200 bg-white">
      <div v-if="card" class="preview flex justify-center py-3.5">
        <ProductivityCard class="w-[186px]" :card="card" :look="settings" />
      </div>
      <div v-for="s in STEPPERS" :key="s.key" class="flex items-center gap-2 border-zinc-100 px-3 py-2 not-first:border-t">
        <span class="flex flex-1 items-center gap-2 text-[15px]"><span class="size-3.5 rounded" :style="{ background: s.swatch }" />{{ t(s.label) }}</span>
        <button class="h-11 min-w-12 rounded-xl bg-zinc-100 font-semibold disabled:opacity-40" :disabled="settings[s.key] <= bounds(s.key)[0]" @click="step(s.key, -5)">−5</button>
        <span class="min-w-14 text-center font-mono text-lg font-bold">{{ settings[s.key] }}{{ s.unit }}</span>
        <button class="h-11 min-w-12 rounded-xl bg-zinc-100 font-semibold disabled:opacity-40" :disabled="settings[s.key] >= bounds(s.key)[1]" @click="step(s.key, 5)">+5</button>
      </div>
      <div class="border-t border-zinc-100 px-3 pt-2 pb-2.5" aria-hidden="true">
        <div class="flex h-3.5 overflow-hidden rounded-full">
          <i class="bg-blue-500" :style="{ width: band.green }" />
          <i class="bg-green-500" :style="{ width: band.greenWidth }" />
          <i class="flex-1 bg-purple-500" />
        </div>
        <div class="mt-1 flex justify-between font-mono text-[10px] text-zinc-400"><span>0%</span><span>{{ band.max }}%</span></div>
      </div>
    </div>
  </section>

  <section class="mx-4 mt-4">
    <div class="overflow-hidden rounded-xl border border-zinc-200 bg-white">
      <SwitchRow :title="t('productivity.bar')" :on="settings.bar" @click="settings = { ...settings, bar: !settings.bar }" />
    </div>
  </section>
</template>

<style scoped>
.preview {
  background: var(--home-background);
}
</style>
