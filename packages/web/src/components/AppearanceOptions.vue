<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { Check } from 'lucide-vue-next'
import type { Appearance, Config } from 'server/config'
import { ref } from 'vue'
import { api } from '../api.ts'
import { homeBackground, homeImage, homeImageProblem, pickHomeImage, setHomeBackground, type AppearancePart } from '../appearance.ts'
import { t, type MessageKey } from '../i18n/index.ts'
import { configQuery } from '../queries.ts'

defineProps<{ parts: readonly AppearancePart[] }>()

const PALETTES: { value: Appearance['palette']; label: MessageKey; from: string; to: string }[] = [
  { value: 'indigo', label: 'appearance.paletteIndigo', from: '#667eea', to: '#372aac' },
  { value: 'sky', label: 'appearance.paletteSky', from: '#3390ec', to: '#2b79c6' },
  { value: 'mist', label: 'appearance.paletteMist', from: '#39608f', to: '#00315b' },
  { value: 'deep', label: 'appearance.paletteDeep', from: '#0060a9', to: '#00315b' },
  { value: 'green', label: 'appearance.paletteGreen', from: '#3c6939', to: '#0b390f' },
]
const INDICATORS: { value: Appearance['indicator']; label: MessageKey }[] = [
  { value: 'color', label: 'appearance.indicatorColor' },
  { value: 'pill', label: 'appearance.indicatorPill' },
]
const CARD_LAYOUTS: { value: Appearance['cardLayout']; label: MessageKey }[] = [
  { value: 'row', label: 'appearance.cardLayoutRow' },
  { value: 'two', label: 'appearance.cardLayoutTwo' },
  { value: 'fraction', label: 'appearance.cardLayoutFraction' },
]
const STATUS_WORDS: { value: Appearance['statusWord']; label: MessageKey }[] = [
  { value: 'corner', label: 'appearance.statusWordCorner' },
  { value: 'icon', label: 'appearance.statusWordIcon' },
  { value: 'inline', label: 'appearance.statusWordInline' },
]

const { data: config } = useQuery(configQuery)
const queryClient = useQueryClient()
const save = useMutation({
  mutationFn: async (next: Appearance) => {
    const res = await api.appearance.$put({ json: next })
    if (!res.ok) throw new Error(`appearance: ${res.status}`)
  },
  onError: () => queryClient.invalidateQueries({ queryKey: ['config'] }),
})
function choose(change: Partial<Appearance>) {
  if (!config.value) return
  const next = { ...config.value.appearance, ...change }
  queryClient.setQueryData<Config>(['config'], (old) => old && { ...old, appearance: next })
  save.mutate(next)
}

const file = ref<HTMLInputElement | null>(null)
function chooseImage() {
  if (homeImage.value) setHomeBackground('image')
  else file.value?.click()
}
async function onFile(e: Event) {
  const input = e.target as HTMLInputElement
  const picked = input.files?.[0]
  input.value = ''
  if (picked) await pickHomeImage(picked)
}
</script>

<template>
  <div class="space-y-3">
    <div v-if="parts.includes('palette') && config">
      <p class="mb-1.5 text-xs font-semibold text-zinc-500">{{ t('appearance.palette') }}</p>
      <div class="grid grid-cols-5 gap-1 rounded-xl bg-zinc-100 p-1">
        <button
          v-for="p in PALETTES"
          :key="p.value"
          class="flex h-16 min-w-0 flex-col items-center justify-center gap-1 rounded-lg text-xs"
          :class="config.appearance.palette === p.value ? 'bg-white font-semibold text-zinc-900 shadow-sm' : 'text-zinc-600'"
          :aria-pressed="config.appearance.palette === p.value"
          @click="choose({ palette: p.value })"
        >
          <span class="flex size-7 items-center justify-center rounded-full text-white" :style="{ background: `linear-gradient(135deg, ${p.from}, ${p.to})` }">
            <Check v-if="config.appearance.palette === p.value" :size="16" />
          </span>
          <span class="max-w-full truncate">{{ t(p.label) }}</span>
        </button>
      </div>
    </div>

    <div v-if="parts.includes('indicator') && config">
      <p class="mb-1.5 text-xs font-semibold text-zinc-500">{{ t('appearance.indicator') }}</p>
      <div class="flex rounded-xl bg-zinc-100 p-1">
        <button
          v-for="o in INDICATORS"
          :key="o.value"
          class="h-11 flex-1 rounded-lg text-sm"
          :class="config.appearance.indicator === o.value ? 'bg-white font-semibold text-zinc-900 shadow-sm' : 'text-zinc-600'"
          :aria-pressed="config.appearance.indicator === o.value"
          @click="choose({ indicator: o.value })"
        >
          {{ t(o.label) }}
        </button>
      </div>
    </div>

    <div v-if="parts.includes('cardLayout') && config">
      <p class="mb-1.5 text-xs font-semibold text-zinc-500">{{ t('appearance.cardLayout') }}</p>
      <div class="flex rounded-xl bg-zinc-100 p-1">
        <button
          v-for="o in CARD_LAYOUTS"
          :key="o.value"
          class="h-11 flex-1 rounded-lg text-sm"
          :class="config.appearance.cardLayout === o.value ? 'bg-white font-semibold text-zinc-900 shadow-sm' : 'text-zinc-600'"
          :aria-pressed="config.appearance.cardLayout === o.value"
          @click="choose({ cardLayout: o.value })"
        >
          {{ t(o.label) }}
        </button>
      </div>
    </div>

    <div v-if="parts.includes('statusWord') && config">
      <p class="mb-1.5 text-xs font-semibold text-zinc-500">{{ t('appearance.statusWord') }}</p>
      <div class="flex rounded-xl bg-zinc-100 p-1">
        <button
          v-for="o in STATUS_WORDS"
          :key="o.value"
          class="h-11 flex-1 rounded-lg text-sm"
          :class="config.appearance.statusWord === o.value ? 'bg-white font-semibold text-zinc-900 shadow-sm' : 'text-zinc-600'"
          :aria-pressed="config.appearance.statusWord === o.value"
          @click="choose({ statusWord: o.value })"
        >
          {{ t(o.label) }}
        </button>
      </div>
    </div>

    <div v-if="parts.includes('background')">
      <p class="mb-1.5 text-xs font-semibold text-zinc-500">{{ t('appearance.background') }}</p>
      <div class="flex rounded-xl bg-zinc-100 p-1">
        <button
          class="h-11 flex-1 rounded-lg text-sm"
          :class="homeBackground === 'gradient' ? 'bg-white font-semibold text-zinc-900 shadow-sm' : 'text-zinc-600'"
          :aria-pressed="homeBackground === 'gradient'"
          @click="setHomeBackground('gradient')"
        >
          {{ t('appearance.backgroundGradient') }}
        </button>
        <button
          class="h-11 flex-1 rounded-lg text-sm"
          :class="homeBackground === 'image' ? 'bg-white font-semibold text-zinc-900 shadow-sm' : 'text-zinc-600'"
          :aria-pressed="homeBackground === 'image'"
          @click="chooseImage"
        >
          {{ t('appearance.backgroundImage') }}
        </button>
      </div>
      <div v-if="homeBackground === 'image' && homeImage" class="mt-2 flex items-center gap-3">
        <img :src="homeImage" alt="" class="h-16 w-12 rounded-lg object-cover" />
        <button class="h-11 rounded-xl bg-zinc-100 px-4 text-sm text-zinc-700" @click="file?.click()">{{ t('appearance.changeImage') }}</button>
      </div>
      <p v-if="homeImageProblem" class="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
        {{ t(homeImageProblem === 'unreadable' ? 'appearance.imageUnreadable' : 'appearance.imageUnsaved') }}
      </p>
      <input ref="file" type="file" accept="image/*" class="hidden" :aria-label="t('appearance.pickImage')" @change="onFile" />
    </div>
  </div>
</template>
