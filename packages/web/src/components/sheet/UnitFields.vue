<script setup lang="ts">
import { t } from '../../i18n/index.ts'
import { stepOf, type UnitForm } from './unitForm.ts'

/** The name of a unit, how many decimals its numbers take, and how far + and − move them. */
defineProps<{ focus?: boolean }>()
const form = defineModel<UnitForm>({ required: true })

/** Decimals that cannot show the step bring it down to their smallest one. */
function setDecimals(decimals: number) {
  const next = { ...form.value, decimals }
  form.value = stepOf(next) === null ? { ...next, step: String(10 ** -decimals) } : next
}

const vFocus = { mounted: (el: HTMLElement, binding: { value: boolean }) => binding.value && el.focus() }
</script>

<template>
  <div>
    <p class="mb-1.5 text-sm text-zinc-500">{{ t('units.name') }}</p>
    <input v-focus="focus" :value="form.name" class="input" enterkeyhint="next" @input="form = { ...form, name: ($event.target as HTMLInputElement).value }" />
    <p class="mt-3 mb-1.5 text-sm text-zinc-500">{{ t('units.decimals') }}</p>
    <div class="seg">
      <button v-for="d in [0, 1, 2]" :key="d" type="button" :class="{ on: form.decimals === d }" @click="setDecimals(d)">{{ d }}</button>
    </div>
    <p class="mt-3 mb-1.5 text-sm text-zinc-500">{{ t('units.step') }}</p>
    <input :value="form.step" class="input" inputmode="decimal" enterkeyhint="done" @input="form = { ...form, step: ($event.target as HTMLInputElement).value }" />
    <p v-if="stepOf(form) === null" class="mt-1 text-sm text-zinc-500">{{ t('units.stepInvalid') }}</p>
  </div>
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
