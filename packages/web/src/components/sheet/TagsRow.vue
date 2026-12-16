<script setup lang="ts">
import { Pencil } from 'lucide-vue-next'
import { computed, inject } from 'vue'
import { t } from '../../i18n/index.ts'
import TagPicker from '../TagPicker.vue'
import { SHEET } from './context.ts'
import type { SheetPlugin } from './plugins.ts'

/**
 * The tags lie open on the record screen itself, picked where they stand; a tag that carries a number takes it from the
 * keypad. The numbers the card's own tag carries sit on the title line, and the pencil arranges the groups.
 */
defineProps<{ plugin: SheetPlugin }>()
const { card, tags, setTags, values, amounts, pad, openValue, editTags } = inject(SHEET)!
const own = computed(() => values.value.filter((v) => v.auto))
const amountText = (tag: string) => {
  const v = amounts.value[tag]
  return v === null || v === undefined ? '—' : v.toFixed(values.value.find((x) => x.tag === tag)!.decimals)
}
</script>

<template>
  <div class="plug flat-tags">
    <div class="row zoned">
      <span class="zone name">
        <span class="k">
          <component :is="plugin.icon" :size="18" class="ico" />
          {{ plugin.name }}
        </span>
      </span>
      <button v-for="v in own" :key="v.tag" class="zone amt" :class="{ empty: amounts[v.tag] == null, held: pad === v.tag }" @click="openValue(v.tag)">
        {{ amountText(v.tag) }}<small class="unit">{{ v.unit }}</small>
      </button>
      <button class="zone edit" :aria-label="t('sheet.edit')" @click="editTags()"><Pencil :size="16" /></button>
    </div>
    <TagPicker
      class="flat"
      :card-id="card.id"
      :editing="false"
      :model-value="tags"
      :values="values"
      :amounts="amounts"
      :active-value="pad"
      @update:model-value="setTags"
      @value="openValue"
    />
  </div>
</template>

<style scoped>
.flat-tags {
  padding-bottom: 6px;
}
.zone.amt .unit {
  margin-left: 2px;
  font-weight: 500;
  opacity: 0.7;
}
.zone.amt.held {
  box-shadow: inset 0 0 0 2px var(--color-indigo-400);
}
.zone.edit {
  justify-content: center;
  width: 44px;
  margin-left: 4px;
  color: var(--color-zinc-400);
}
</style>
