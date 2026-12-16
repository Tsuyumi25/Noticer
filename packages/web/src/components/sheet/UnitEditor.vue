<script setup lang="ts">
import { computed, ref } from 'vue'
import { t } from '../../i18n/index.ts'
import UnitFields from './UnitFields.vue'
import { readUnit, unitForm, type UnitDraft } from './unitForm.ts'

/** A new unit, made from the record screen. */
defineProps<{ error?: string }>()
const emit = defineEmits<{ save: [unit: UnitDraft]; cancel: [] }>()

const form = ref(unitForm())
const unit = computed(() => readUnit(form.value))

function save() {
  if (unit.value) emit('save', unit.value)
}
</script>

<template>
  <form class="shrink-0 px-4 pt-1" @submit.prevent="save">
    <UnitFields v-model="form" focus />
    <p v-if="error" class="mt-2 text-sm text-red-600">{{ error }}</p>
    <div class="grid grid-cols-2 gap-3 pt-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
      <button type="button" class="h-12 rounded-xl bg-zinc-100 font-semibold" @click="emit('cancel')">{{ t('common.cancel') }}</button>
      <button type="submit" class="h-12 rounded-xl bg-indigo-50 font-semibold text-indigo-700 disabled:opacity-40" :disabled="!unit">{{ t('common.ok') }}</button>
    </div>
  </form>
</template>
