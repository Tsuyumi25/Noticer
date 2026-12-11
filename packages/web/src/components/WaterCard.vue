<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query'
import type { Appearance } from 'server/config'
import type { CardModel } from 'server/dashboard'
import { computed } from 'vue'
import { t, type MessageKey } from '../i18n/index.ts'
import { configQuery } from '../queries.ts'
import { ACCENT, BACKGROUND, formatHours, hasStatusIcon, WAVE_SECONDS, type StateWord } from '../status.ts'
import DailyStrip from './DailyStrip.vue'
import ReportCorner from './ReportCorner.vue'
import StatusCorner from './StatusCorner.vue'
import WaterSurface from './WaterSurface.vue'

const props = defineProps<{ card: CardModel }>()
const emit = defineEmits<{ review: [] }>()

const WORDS: Record<StateWord, MessageKey> = {
  noLimit: 'card.noLimit',
  never: 'card.never',
  ready: 'card.ready',
  tooSoon: 'card.tooSoon',
  almostDue: 'card.almostDue',
}

const { data: config } = useQuery(configQuery)
const layout = computed<Appearance['cardLayout']>(() => config.value?.appearance.cardLayout ?? 'two')
const place = computed<Appearance['statusWord']>(() => config.value?.appearance.statusWord ?? 'corner')

const now = computed(() => formatHours(props.card.nowHours))
const max = computed(() => (props.card.maxHours == null ? null : formatHours(props.card.maxHours)))

/** Countdown cards show their status as an icon; every other state is a word, or an icon in its place. */
const state = computed<StateWord | null>(() => {
  const { mode, status } = props.card
  if (mode === 'late' && hasStatusIcon(status)) return null
  if (mode === null) return 'noLimit'
  if (status === 'unknown') return 'never'
  if (mode === 'soon') return status === 'good' ? 'ready' : 'tooSoon'
  return 'almostDue'
})
const corner = computed(() => {
  if (state.value === null) return { icon: props.card.status }
  const word = t(WORDS[state.value])
  if (place.value === 'icon') return { icon: state.value, word }
  return place.value === 'corner' ? { word } : {}
})
const pill = computed(() => (place.value === 'inline' && state.value !== null ? t(WORDS[state.value]) : null))

// A tracked card that has never been recorded has no "since" to show.
const label = computed(() => (props.card.mode !== null && props.card.nowHours === null ? t('card.never') : t('card.since')))
</script>

<template>
  <div class="card" :style="{ '--accent': ACCENT[card.status], background: BACKGROUND[card.status] }">
    <WaterSurface :height="100 - card.progress" :seconds="WAVE_SECONDS[card.status]" :color="ACCENT[card.status]" />
    <StatusCorner v-bind="corner" />
    <div class="body">
      <div class="name">{{ card.name }}</div>
      <div class="content" :style="{ '--chars': now.value.length, '--side': max ? max.value.length + max.unit.length + 1 : 0 }">
        <template v-if="layout === 'row'">
          <div class="row">
            <span class="emoji">{{ card.emoji }}</span>
            <span class="now">{{ now.value }}<small>{{ now.unit }}</small></span>
            <span v-if="max" class="max">/{{ max.value }}{{ max.unit }}</span>
          </div>
          <span v-if="pill" class="pill">{{ pill }}</span>
        </template>
        <template v-else-if="layout === 'two'">
          <div class="row">
            <span class="emoji">{{ card.emoji }}</span>
            <span class="now lg">{{ now.value }}<small>{{ now.unit }}</small></span>
          </div>
          <div class="meta">
            <span v-if="pill" class="pill">{{ pill }}</span><template v-else>{{ label }}</template>
            <template v-if="max"> · {{ t('card.limit') }} {{ max.value }}{{ max.unit }}</template>
          </div>
        </template>
        <template v-else>
          <div class="row middle">
            <span class="emoji md">{{ card.emoji }}</span>
            <span class="now xl">{{ now.value }}<small>{{ now.unit }}</small></span>
            <span class="side">
              <span class="meta">{{ label }}</span>
              <span v-if="max" class="max">/{{ max.value }}{{ max.unit }}</span>
            </span>
          </div>
          <span v-if="pill" class="pill">{{ pill }}</span>
        </template>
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
/* Clear of the corner on both sides, so the name stays centred. */
.name {
  max-width: 100%;
  padding: 0 20px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.3;
}
.content {
  flex: 1;
  width: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 0 4%;
  container-type: inline-size;
}
.row {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 8px;
  max-width: 100%;
}
.row.middle {
  align-items: center;
}
.emoji {
  font-size: 18px;
  line-height: 1;
}
.emoji.md {
  font-size: 24px;
}
/* The number takes the width the emoji, gaps, unit and limit leave, up to its own size: a long one on a narrow card shrinks. */
.now {
  --size: 20px;
  --fixed: calc(46px + var(--side) * 7.3px);
  color: var(--accent);
  font: 700 20px ui-monospace, 'SF Mono', Menlo, monospace;
  font-size: min(var(--size), calc((100cqi - var(--fixed)) / (var(--chars) * 0.62)));
  line-height: 1;
  white-space: nowrap;
}
.now.lg {
  --size: 24px;
  --fixed: 40px;
}
.now.xl {
  --size: 28px;
  --fixed: calc(54px + max(var(--side) * 7.3px, 24px));
}
small {
  font-size: 11px;
  margin-left: 1px;
}
.max {
  color: var(--color-gray-700);
  font: 12px ui-monospace, 'SF Mono', Menlo, monospace;
  white-space: nowrap;
}
.meta {
  font-size: 11px;
  line-height: 1.2;
  color: var(--color-slate-500);
  white-space: nowrap;
}
.side {
  display: flex;
  flex-direction: column;
  gap: 2px;
  line-height: 1.1;
}
.pill {
  padding: 0 5px;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 15px;
  color: var(--accent);
  border: 1px solid color-mix(in srgb, var(--accent) 60%, transparent);
  border-radius: 6px;
  background: color-mix(in srgb, var(--color-white) 80%, transparent);
  white-space: nowrap;
}
</style>
