<script setup lang="ts">
import { watch } from 'vue'
import { useRoute } from 'vue-router'
import { t } from '../i18n/index.ts'
import { cornerShown } from '../todoSide.ts'
import { dismissUndo, takeUndo, undoable } from '../undo.ts'
import { isDesktop } from '../viewport.ts'

/**
 * What was just thrown away, with the way to take it back, at the foot of the screen for a few seconds. It floats over
 * everything, a sheet still open under the closed one included. Another page cannot reopen what this one threw away,
 * so leaving the page ends it.
 */
const route = useRoute()
watch(() => route.path, dismissUndo)
</script>

<template>
  <Transition name="undo">
    <div
      v-if="undoable"
      role="status"
      class="fixed z-[60] flex items-center gap-2 rounded-xl bg-zinc-800 py-1 pr-1 pl-4 text-sm text-white shadow-lg"
      :class="
        isDesktop
          ? 'bottom-4 left-1/2 w-[min(28rem,calc(100vw-2rem))] -translate-x-1/2'
          : cornerShown
            ? 'right-[84px] bottom-[calc(76px+env(safe-area-inset-bottom))] left-3 min-h-14'
            : 'inset-x-3 bottom-[calc(72px+env(safe-area-inset-bottom))]'
      "
    >
      <span class="min-w-0 flex-1">{{ undoable.message }}</span>
      <button class="h-11 shrink-0 rounded-lg px-3 font-semibold text-indigo-300" @click="takeUndo">{{ t('undo.undo') }}</button>
    </div>
  </Transition>
</template>

<style scoped>
.undo-enter-active,
.undo-leave-active {
  transition: opacity 0.2s;
}
.undo-enter-from,
.undo-leave-to {
  opacity: 0;
}
</style>
