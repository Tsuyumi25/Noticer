<script setup lang="ts">
import { inject, onMounted, ref, watch } from 'vue'
import { t } from '../../i18n/index.ts'
import { SHEET } from './context.ts'
import type { SheetPlugin } from './plugins.ts'
import SheetRow from './SheetRow.vue'

/** The note is written on the row itself, so the field grows with what is in it. */
defineProps<{ plugin: SheetPlugin }>()
const { note } = inject(SHEET)!
const field = ref<HTMLTextAreaElement | null>(null)

function fit() {
  const el = field.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}

onMounted(fit)
watch(note, () => fit())
</script>

<template>
  <SheetRow :icon="plugin.icon">
    <textarea
      ref="field"
      v-model="note"
      rows="1"
      class="notefield"
      :aria-label="t('sheet.note')"
      :placeholder="t('sheet.notePlaceholder')"
      @input="fit"
    />
  </SheetRow>
</template>
