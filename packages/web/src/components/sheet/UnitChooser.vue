<script setup lang="ts">
import { Check, Plus } from 'lucide-vue-next'
import { t } from '../../i18n/index.ts'

/** One row per unit with how it keeps numbers; a tag already in one can also leave it and carry none. A card's own tag (`locked`) only leaves. */
const props = defineProps<{
  units: { name: string; decimals: number; step: number }[]
  /** The unit the tag is in now. */
  current: string | null
  tag: string
  locked?: boolean
  error?: string
}>()
const emit = defineEmits<{ choose: [unit: string | null]; create: []; cancel: [] }>()
</script>

<template>
  <div class="shrink-0 px-4">
    <ul class="divide-y divide-zinc-100">
      <li v-if="props.locked" class="py-3 text-sm text-zinc-500">{{ t('units.rootTag', { tag: props.tag }) }}</li>
      <li v-for="u in props.locked ? [] : units" :key="u.name">
        <button class="row" :class="{ on: u.name === current }" @click="u.name !== current && emit('choose', u.name)">
          <span class="min-w-0 flex-1 truncate">{{ u.name }}</span>
          <span class="shrink-0 text-sm text-zinc-400">{{ t('units.summary', { decimals: u.decimals, step: u.step }) }}</span>
          <Check v-if="u.name === current" :size="18" class="shrink-0" />
        </button>
      </li>
      <li v-if="!props.locked">
        <button class="row text-indigo-600" @click="emit('create')"><Plus :size="18" />{{ t('units.new') }}</button>
      </li>
      <li v-if="current !== null">
        <button class="row text-red-600" @click="emit('choose', null)">{{ t('units.none') }}</button>
      </li>
    </ul>
    <p v-if="error" class="pt-2 text-sm text-red-600">{{ error }}</p>
    <div class="pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
      <button class="h-12 w-full rounded-xl bg-zinc-100 font-semibold" @click="emit('cancel')">{{ t('common.cancel') }}</button>
    </div>
  </div>
</template>

<style scoped>
.row {
  display: flex;
  width: 100%;
  min-height: 52px;
  align-items: center;
  gap: 8px;
  font-size: 16px;
  text-align: left;
}
.row.on {
  color: var(--color-indigo-700);
  font-weight: 600;
}
</style>
