<script setup lang="ts">
import type { Rules } from 'server/config'
import BackBlock from './BackBlock.vue'
import { provideRules, type RulesData } from './context.ts'
import FindBlock from './FindBlock.vue'
import NowBlock from './NowBlock.vue'
import RulePicker from './RulePicker.vue'
import RulesPreview from './RulesPreview.vue'
import FoundRecords from './FoundRecords.vue'

/** `draft`: the rules to start from instead of the saved ones, after a discard was undone. */
const props = defineProps<{ data: RulesData; draft?: Rules }>()
const { draft, tab, picker, dirty, closePicker } = provideRules(props.data, props.draft)

defineExpose({ draft, picker, dirty, closePicker })
</script>

<template>
  <RulesPreview />
  <template v-if="tab === 'now'">
    <FindBlock tab="now" />
    <NowBlock />
  </template>
  <template v-else>
    <BackBlock />
    <FindBlock v-if="draft.back" tab="back" />
  </template>
  <FoundRecords />
  <RulePicker v-if="picker" />
</template>
