<script setup lang="ts">
import { X } from 'lucide-vue-next'
import { t } from '../i18n/index.ts'

/**
 * A tag that carries a number: its name, and under it the number it carries or last carried. The number line always
 * takes its room and picking or holding it only recolours, so no chip around it moves. The cross that takes it off sits
 * on its corner whether it shows or not.
 */
defineProps<{ label: string; emoji?: string; picked: boolean; held: boolean; text: string }>()
const emit = defineEmits<{ tap: []; clear: [] }>()
</script>

<template>
  <span class="counted-wrap">
    <button class="chip counted" :class="{ on: picked, focus: held }" :data-tag="label" @click="emit('tap')">
      <span class="iname"><span v-if="emoji" class="emoji">{{ emoji }}</span>{{ label }}</span>
      <span class="iamt" :class="{ hint: !picked }">{{ text || '\u00a0' }}</span>
    </button>
    <button
      class="unpick"
      :class="{ shown: picked }"
      :tabindex="picked ? 0 : -1"
      :aria-hidden="!picked"
      :aria-label="t('items.clear', { item: label })"
      @click="emit('clear')"
    >
      <X :size="12" :stroke-width="3" />
    </button>
  </span>
</template>

<style scoped>
.counted-wrap {
  position: relative;
  display: inline-flex;
}
.chip.counted {
  position: relative;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  padding: 6px 12px;
  border: 2px solid var(--color-gray-200);
  border-radius: 12px;
  background: var(--color-white);
  color: var(--color-gray-700);
  font-size: 0.9rem;
  font-weight: 500;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;
}
.chip.counted::after {
  content: '';
  position: absolute;
  inset: -4px 0;
}
.chip.counted.on {
  border-color: var(--color-brand);
  background: var(--color-brand);
  color: var(--color-white);
}
.chip.counted.focus {
  box-shadow:
    0 0 0 2px var(--color-white),
    0 0 0 4px var(--color-indigo-800);
}
.iname {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.emoji {
  font-size: 1.2rem;
  line-height: 1;
}
.iamt {
  min-width: 4ch;
  font-size: 0.75rem;
  line-height: 1rem;
  font-variant-numeric: tabular-nums;
  text-align: center;
}
.iamt.hint {
  color: var(--color-zinc-400);
}
/* Its touch area reaches past the small circle to 44px. */
.unpick {
  position: absolute;
  top: -7px;
  right: -7px;
  z-index: 1;
  display: grid;
  width: 20px;
  height: 20px;
  place-items: center;
  border-radius: 50%;
  background: var(--color-zinc-700);
  box-shadow: 0 0 0 2px var(--color-white);
  color: var(--color-white);
  opacity: 0;
  pointer-events: none;
}
.unpick.shown {
  opacity: 1;
  pointer-events: auto;
}
.unpick::after {
  content: '';
  position: absolute;
  inset: -12px;
}
</style>
