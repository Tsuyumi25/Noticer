<script setup lang="ts">
import { inject } from 'vue'
import { t } from '../../i18n/index.ts'
import { SHEET } from './context.ts'
import type { SheetPlugin } from './plugins.ts'
import SheetRow from './SheetRow.vue'

/**
 * A single-choice question: its name heads the line and its options share the width below, each its emoji over its
 * words. One tap answers it; another takes the answer back unless the question is required.
 */
const props = defineProps<{ plugin: SheetPlugin }>()
const { choices, answer } = inject(SHEET)!
const input = props.plugin.choice!
</script>

<template>
  <SheetRow v-if="choices">
    <div class="question">
      <span class="qhead">
        <component :is="plugin.icon" :size="16" class="ico" />{{ plugin.name }}<template v-if="!input.required"> · {{ t('fact.optional') }}</template>
      </span>
      <div class="opts" role="group" :aria-label="plugin.name">
        <button
          v-for="o in input.options"
          :key="o.value"
          class="opt"
          :class="{ on: choices[input.key] === o.value }"
          :aria-pressed="choices[input.key] === o.value"
          @click="answer(input.key, o.value, input.required === true)"
        >
          <span class="oe">{{ o.value }}</span>
          <span class="ol">{{ o.label }}</span>
        </button>
      </div>
    </div>
  </SheetRow>
</template>
