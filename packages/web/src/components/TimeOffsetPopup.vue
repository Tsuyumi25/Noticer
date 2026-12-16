<script setup lang="ts">
import { ref } from 'vue'
import { t } from '../i18n/index.ts'
import { isDesktop } from '../viewport.ts'
import TimeOffsetInput from './TimeOffsetInput.vue'

/** The time picker as a window of its own: the pick only reaches the sheet behind it when it is confirmed. */
const props = defineProps<{ modelValue: number | null }>()
const emit = defineEmits<{ 'update:modelValue': [value: number | null]; close: [] }>()
const centered = isDesktop.value

const pending = ref(props.modelValue)
const input = ref<InstanceType<typeof TimeOffsetInput> | null>(null)

function done() {
  input.value?.commit()
  emit('update:modelValue', pending.value)
  emit('close')
}
</script>

<template>
  <Teleport to="body">
    <div :class="{ scrim: centered }" @click.self="centered && emit('close')">
      <div class="popup" :class="{ panel: centered }">
        <TimeOffsetInput ref="input" v-model="pending">
          <template #title>
            <h2 class="text-[17px] font-semibold">{{ t('time.title') }}</h2>
          </template>
        </TimeOffsetInput>
        <footer class="grid shrink-0 grid-cols-2 gap-3 border-t border-zinc-200 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <button class="h-12 rounded-xl bg-zinc-100 font-semibold" @click="emit('close')">{{ t('common.cancel') }}</button>
          <button class="h-12 rounded-xl bg-indigo-600 font-semibold text-white" @click="done">{{ t('common.done') }}</button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.popup {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  flex-direction: column;
  padding-top: env(safe-area-inset-top);
  background: var(--color-white);
}
.scrim {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgb(0 0 0 / 0.3);
}
.popup.panel {
  position: relative;
  inset: auto;
  width: 440px;
  height: min(760px, calc(100dvh - 60px));
  padding-top: 0;
  overflow: hidden;
  border-radius: 16px;
  box-shadow: 0 24px 60px rgb(0 0 0 / 0.3);
}
</style>
