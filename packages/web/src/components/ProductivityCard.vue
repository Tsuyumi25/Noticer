<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query'
import type { Appearance, Productivity } from 'server/config'
import type { CardModel } from 'server/dashboard'
import { bandOf } from 'server/productivity'
import { computed } from 'vue'
import { t } from '../i18n/index.ts'
import { configQuery } from '../queries.ts'
import { tagColors } from '../tagColors.ts'
import DailyStrip from './DailyStrip.vue'
import WaterSurface from './WaterSurface.vue'

/** `look` previews thresholds and the bar before they are saved. */
const props = defineProps<{ card: CardModel; look?: Pick<Productivity, 'green' | 'purple' | 'bar'> }>()
const emit = defineEmits<{ review: [] }>()

const BAND = {
  blue: { accent: '#3b82f6', background: '#eff6ff' },
  good: { accent: '#22c55e', background: '#f0fdf4' },
  purple: { accent: '#a855f7', background: '#faf5ff' },
} as const

const { data: config } = useQuery(configQuery)
const layout = computed<Appearance['cardLayout']>(() => config.value?.appearance.cardLayout ?? 'two')
const face = computed(() => {
  const own = props.card.productivity!
  return props.look ? { ...own, green: props.look.green, purple: props.look.purple, bar: props.look.bar } : own
})
const band = computed(() => {
  const state = bandOf(face.value.percent, face.value)
  return state === 'purple' || state === 'good' ? BAND[state] : BAND.blue
})
const strip = computed(() => {
  const s = props.card.strip!
  return props.look ? { ...s, states: s.shown.map((p) => bandOf(p ?? 0, face.value)) } : s
})
const segments = computed(() => {
  const colors = config.value ? tagColors(config.value) : new Map<string, string>()
  const scale = Math.max(face.value.used, face.value.denom)
  return face.value.entries.map((e) => ({
    id: e.id,
    width: `${(e.cells / scale) * 100}%`,
    color: e.tags.map((tag) => colors.get(tag)).find(Boolean) ?? '#a1a1aa',
  }))
})
const mark = computed(() => (face.value.used > face.value.denom ? `${(face.value.denom / face.value.used) * 100}%` : null))
</script>

<template>
  <div class="card" :style="{ '--accent': band.accent, background: band.background }">
    <WaterSurface :height="card.progress" :seconds="6" :color="band.accent" />
    <div class="body">
      <div class="name">{{ card.name }}</div>
      <div class="content" :style="{ '--chars': String(face.percent).length, '--side': `${face.used}/${face.denom}`.length }">
        <div v-if="layout === 'row'" class="row">
          <span class="emoji">{{ card.emoji }}</span>
          <span class="now">{{ face.percent }}<small>%</small></span>
          <span class="frac">{{ face.used }}/{{ face.denom }}</span>
        </div>
        <template v-else-if="layout === 'two'">
          <div class="row">
            <span class="emoji">{{ card.emoji }}</span>
            <span class="now lg">{{ face.percent }}<small>%</small></span>
          </div>
          <div class="meta">{{ face.used }}/{{ face.denom }}<small>{{ t('productivity.cells') }}</small></div>
        </template>
        <div v-else class="row middle">
          <span class="emoji md">{{ card.emoji }}</span>
          <span class="now xl">{{ face.percent }}<small>%</small></span>
          <span class="side">
            <span class="meta">{{ t('productivity.cells') }}</span>
            <span class="frac">{{ face.used }}/{{ face.denom }}</span>
          </span>
        </div>
        <div v-if="face.bar" class="seg">
          <i v-for="s in segments" :key="s.id" :style="{ width: s.width, background: s.color }" />
          <b v-if="mark" :style="{ left: mark }" />
        </div>
      </div>
      <DailyStrip :strip="strip" @report="emit('review')" />
    </div>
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
  max-width: 100%;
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
  gap: 6px;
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
/* The number takes the width the emoji, gaps, % and fraction leave, up to its own size. */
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
  --fixed: calc(54px + var(--side) * 7.3px);
}
.now small {
  font-size: 11px;
  margin-left: 1px;
}
.frac {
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
.meta small {
  font-size: inherit;
  margin-left: 0.25em;
}
.side {
  display: flex;
  flex-direction: column;
  gap: 2px;
  line-height: 1.1;
}
.seg {
  position: relative;
  display: flex;
  gap: 1px;
  width: 100%;
  height: 10px;
  border-radius: 5px;
  overflow: hidden;
  background: color-mix(in oklab, var(--accent) 14%, white);
}
.seg i {
  height: 100%;
}
.seg b {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  margin-left: -1px;
  background: var(--color-slate-900);
}
</style>
