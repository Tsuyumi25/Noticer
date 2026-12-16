<script setup lang="ts">
import { Pencil } from 'lucide-vue-next'
import { computed, inject } from 'vue'
import { t } from '../../i18n/index.ts'
import TagPicker from '../TagPicker.vue'
import { SHEET } from './context.ts'
import type { SheetPlugin } from './plugins.ts'

/**
 * The tags lie open on the record screen itself, picked where they stand; an item goes to the number bar. The record's
 * own number sits on the title line, a tap away from the bar, and the pencil arranges the groups.
 */
defineProps<{ plugin: SheetPlugin }>()
const { card, tags, setTags, isItem, itemText, ownText, hand, unitFor, takeItem, clearItem, chooseUnit, holdOwn, editTags } = inject(SHEET)!
/** The tag whose unit is being chosen, else the one in hand. */
const focus = computed(() => unitFor.value ?? hand.value?.owner ?? null)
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
      <button v-if="ownText !== null" class="zone amt" :class="{ held: hand?.owner === null }" @click="holdOwn()">{{ ownText }}</button>
      <button class="zone edit" :aria-label="t('sheet.edit')" @click="editTags()"><Pencil :size="16" /></button>
    </div>
    <TagPicker
      class="flat"
      :card-id="card.id"
      :editing="false"
      :model-value="tags"
      :is-item="isItem"
      :item-text="itemText"
      :focus="focus"
      @update:model-value="setTags"
      @item="takeItem"
      @clear="clearItem"
      @hold="chooseUnit"
    />
  </div>
</template>

<style scoped>
.flat-tags {
  padding-bottom: 6px;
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
