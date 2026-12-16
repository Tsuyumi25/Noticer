<script setup lang="ts">
import { ChevronRight } from 'lucide-vue-next'
import { inject } from 'vue'
import { SHEET } from './context.ts'
import type { SheetPlugin } from './plugins.ts'
import SheetRow from './SheetRow.vue'

const props = defineProps<{ plugin: SheetPlugin }>()
const { happenedAt, timeLabel, open } = inject(SHEET)!
</script>

<template>
  <SheetRow :icon="plugin.icon" :name="plugin.name" tappable @click="open(props.plugin)">
    <span class="v" :class="{ alt: happenedAt !== null }">{{ timeLabel }}</span>
    <ChevronRight :size="18" class="chev" />
  </SheetRow>
</template>
