<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '../../i18n/index.ts'

/** A unit as someone keeps it: its name, how many decimals its numbers take, and how far one step moves them. */
export interface UnitDraft {
  name: string
  decimals: number
  step: number
}

const props = defineProps<{ unit?: UnitDraft; error?: string }>()
const emit = defineEmits<{ save: [unit: UnitDraft]; cancel: [] }>()

const name = ref(props.unit?.name ?? '')
const decimals = ref(props.unit?.decimals ?? 0)
const step = ref(String(props.unit?.step ?? 1))

/** A step above zero that the decimals can show. */
const stepValue = computed(() => {
  const n = Number(step.value)
  return Number.isFinite(n) && n > 0 && Number(n.toFixed(decimals.value)) === n ? n : null
})
const ready = computed(() => name.value.trim() !== '' && stepValue.value !== null)

function setDecimals(d: number) {
  decimals.value = d
  // A step the new decimals cannot show falls to their smallest one.
  if (stepValue.value === null) step.value = String(10 ** -d)
}

function save() {
  if (ready.value) emit('save', { name: name.value.trim(), decimals: decimals.value, step: stepValue.value! })
}

const vFocus = { mounted: (el: HTMLElement) => el.focus() }
</script>

<template>
  <form class="shrink-0 px-4 pt-1" @submit.prevent="save">
    <p class="mb-1.5 text-sm text-zinc-500">{{ t('units.name') }}</p>
    <input v-model="name" v-focus class="input" enterkeyhint="next" />
    <p class="mt-3 mb-1.5 text-sm text-zinc-500">{{ t('units.decimals') }}</p>
    <div class="seg">
      <button v-for="d in [0, 1, 2]" :key="d" type="button" :class="{ on: decimals === d }" @click="setDecimals(d)">{{ d }}</button>
    </div>
    <p class="mt-3 mb-1.5 text-sm text-zinc-500">{{ t('units.step') }}</p>
    <input v-model="step" class="input" inputmode="decimal" enterkeyhint="done" />
    <p v-if="stepValue === null" class="mt-1 text-sm text-zinc-500">{{ t('units.stepInvalid') }}</p>
    <p v-if="error" class="mt-2 text-sm text-red-600">{{ error }}</p>
    <div class="grid grid-cols-2 gap-3 pt-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
      <button type="button" class="h-12 rounded-xl bg-zinc-100 font-semibold" @click="emit('cancel')">{{ t('common.cancel') }}</button>
      <button type="submit" class="h-12 rounded-xl bg-indigo-50 font-semibold text-indigo-700 disabled:opacity-40" :disabled="!ready">{{ t('common.ok') }}</button>
    </div>
  </form>
</template>

<style scoped>
.input {
  width: 100%;
  height: 44px;
  padding: 0 12px;
  border: 1px solid var(--color-zinc-300);
  border-radius: 10px;
  font-size: 16px;
}
.seg {
  display: grid;
  grid-auto-columns: 1fr;
  grid-auto-flow: column;
  gap: 8px;
}
.seg button {
  height: 44px;
  border: 1px solid var(--color-gray-200);
  border-radius: 10px;
}
.seg button.on {
  border-color: var(--color-indigo-400);
  background: var(--color-indigo-50);
  color: var(--color-indigo-800);
  font-weight: 600;
}
</style>
