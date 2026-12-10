<script setup lang="ts">
import type { CardModel } from 'server/dashboard'
import { computed } from 'vue'
import { t } from '../i18n/index.ts'
import { ACCENT, BACKGROUND, formatHours, hasStatusIcon, WAVE_SECONDS } from '../status.ts'
import DailyStrip from './DailyStrip.vue'
import ReportCorner from './ReportCorner.vue'
import StatusCorner from './StatusCorner.vue'
import WaterSurface from './WaterSurface.vue'

const props = defineProps<{ card: CardModel }>()
const emit = defineEmits<{ review: [] }>()

const now = computed(() => formatHours(props.card.nowHours))
const max = computed(() => formatHours(props.card.maxHours))

/** Countdown cards get a corner symbol; everything else gets a status word. */
const corner = computed(() => {
  const { mode, status } = props.card
  if (mode === 'late' && hasStatusIcon(status)) return { icon: status }
  if (mode === null) return { word: t('card.noLimit') }
  if (status === 'unknown') return { word: t('card.never') }
  if (mode === 'soon') return { word: status === 'good' ? t('card.ready') : t('card.tooSoon') }
  return { word: t('card.almostDue') }
})

// A tracked card that has never been recorded has no "since" to show.
const label = computed(() => (props.card.mode !== null && props.card.nowHours === null ? t('card.never') : t('card.since')))
</script>

<template>
  <div class="card" :style="{ '--accent': ACCENT[card.status], background: BACKGROUND[card.status] }">
    <WaterSurface :height="100 - card.progress" :seconds="WAVE_SECONDS[card.status]" :color="ACCENT[card.status]" />
    <StatusCorner v-bind="corner" />
    <div class="body">
      <div class="name">{{ card.name }}</div>
      <div class="content">
        <span class="emoji">{{ card.emoji }}</span>
        <div class="time">
          <div class="label">{{ label }}</div>
          <div class="now">{{ now.value }}<small>{{ now.unit }}</small></div>
          <template v-if="card.maxHours != null">
            <div class="rule" />
            <div class="max">{{ max.value }}<small>{{ max.unit }}</small></div>
          </template>
        </div>
      </div>
      <DailyStrip v-if="card.strip" :strip="card.strip" @report="emit('review')" />
    </div>
    <ReportCorner v-if="!card.strip" @click.stop="emit('review')" />
  </div>
</template>

<style scoped>
.card {
  position: relative;
  overflow: hidden;
  height: 125px;
  min-width: 0;
  border-radius: 12px;
  border: 2px solid var(--accent);
  box-shadow: color-mix(in oklab, var(--color-slate-900) 18%, transparent) 0 4px 12px;
}
.body {
  --edge-x: 6px;
  --edge-b: 7px;
  position: relative;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  padding: 8px var(--edge-x) var(--edge-b);
}
.name {
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
}
.content {
  flex: 1;
  width: 100%;
  display: flex;
  align-items: center;
  padding: 0 10%;
}
.emoji {
  flex: 1;
  text-align: center;
  font-size: 24px;
  line-height: 1;
}
.time {
  flex: 3;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  line-height: 1;
}
.label {
  font-size: 11px;
  color: var(--color-slate-500);
}
.now {
  color: var(--accent);
  font: 700 20px ui-monospace, 'SF Mono', Menlo, monospace;
  white-space: nowrap;
}
.max {
  color: var(--color-gray-700);
  font: 12px ui-monospace, 'SF Mono', Menlo, monospace;
}
small {
  font-size: 11px;
  margin-left: 1px;
}
.rule {
  width: 48px;
  height: 1px;
  background: var(--color-gray-700);
  opacity: 0.2;
}
</style>
