<script setup lang="ts">
import { ChevronDown } from 'lucide-vue-next'
import { computed, onUnmounted, ref } from 'vue'
import { t } from '../i18n/index.ts'
import { useSheetDrag } from '../sheetDrag.ts'

/**
 * The editor an input plugin opens: the record screen's own sheet again, slid up from the bottom and
 * pulled back down to close. It comes at one of two heights: as tall as its content, or as tall as the
 * screen, covering the list. `actions` is what its button row offers: both ways out, only the way that
 * keeps the change, or neither.
 */
const props = defineProps<{ title: string; full?: boolean; actions?: 'both' | 'done' | 'none' }>()
const emit = defineEmits<{ cancel: []; done: [] }>()

/** How much of the screen the on-screen keyboard takes, so the editor rides above it. */
const keyboard = ref(0)
function measure() {
  const view = window.visualViewport
  keyboard.value = view ? Math.max(0, Math.round(window.innerHeight - view.height - view.offsetTop)) : 0
}
measure()
window.visualViewport?.addEventListener('resize', measure)
window.visualViewport?.addEventListener('scroll', measure)
onUnmounted(() => {
  window.visualViewport?.removeEventListener('resize', measure)
  window.visualViewport?.removeEventListener('scroll', measure)
})

/** Which way out the pull or the button asked for; it reaches the sheet once the editor has slid away. */
let asked: 'cancel' | 'done' = 'done'
const { sheet, sheetStyle, animated, leaving, leave, isLeaveEnd, onTouchStart, onTouchMove, onTouchEnd } = useSheetDrag({
  // A pull down keeps what was set, as closing by the handle does.
  onRequestClose: () => close('done'),
  // While tags are being arranged a press may become a drag of its own, and so may one on a row's handle; neither is a pull.
  canDrag: (e) => !(e.target as Element).closest('[data-tag], [data-handle]'),
  peek: true,
})

function close(kind: 'cancel' | 'done') {
  if (leaving.value) return
  asked = kind
  leave()
}
defineExpose({ close })

function onTransitionEnd(e: TransitionEvent) {
  if (!isLeaveEnd(e)) return
  if (asked === 'cancel') emit('cancel')
  else emit('done')
}

/** The screen's own height is the full one; the content height stops at 62% of what the keyboard leaves. */
const style = computed(() => ({
  ...sheetStyle.value,
  bottom: `${keyboard.value}px`,
  ...(props.full ? {} : { maxHeight: `calc((100% - ${keyboard.value}px) * 0.62)` }),
}))
const safeBottom = computed(() => (keyboard.value > 0 ? '0.75rem' : 'calc(0.75rem + env(safe-area-inset-bottom))'))
</script>

<template>
  <section
    ref="sheet"
    class="dock"
    :class="[{ full }, { 'sheet-animated': animated }]"
    :style="style"
    role="dialog"
    :aria-label="title"
    @touchstart="onTouchStart"
    @touchmove="onTouchMove"
    @touchend="onTouchEnd"
    @touchcancel="onTouchEnd"
    @transitionend="onTransitionEnd"
  >
    <div class="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-zinc-300" />
    <header class="flex min-h-11 shrink-0 items-center justify-between py-1 pr-2 pl-4">
      <h3 class="font-semibold">{{ title }}</h3>
      <div class="flex items-center gap-1">
        <slot name="action" />
        <button class="flex h-11 w-11 items-center justify-center text-zinc-400" :aria-label="t('common.close')" @click="close('done')">
          <ChevronDown :size="20" />
        </button>
      </div>
    </header>
    <div class="flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain">
      <slot />
    </div>
    <footer
      v-if="actions !== 'none'"
      class="grid shrink-0 gap-3 border-t border-zinc-200 px-4 pt-3"
      :class="actions === 'done' ? 'grid-cols-1' : 'grid-cols-2'"
      :style="{ paddingBottom: safeBottom }"
    >
      <button v-if="actions !== 'done'" class="h-12 rounded-xl bg-zinc-100 font-semibold" @click="close('cancel')">{{ t('common.cancel') }}</button>
      <button class="h-12 rounded-xl bg-indigo-50 font-semibold text-indigo-700" @click="close('done')">{{ t('common.done') }}</button>
    </footer>
  </section>
</template>

<style scoped>
.dock {
  position: absolute;
  right: 0;
  left: 0;
  z-index: 40;
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--color-zinc-200);
  border-radius: 16px 16px 0 0;
  background: var(--color-white);
  box-shadow: 0 -10px 30px rgb(0 0 0 / 0.12);
}
.dock.full {
  top: 0;
}
</style>
