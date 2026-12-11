<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query'
import type { CardModel } from 'server/dashboard'
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import { t } from '../i18n/index.ts'
import { configQuery } from '../queries.ts'
import { arrangeStrip } from '../strip.ts'

const props = defineProps<{ strip: NonNullable<CardModel['strip']> }>()
const emit = defineEmits<{ report: [] }>()
const { data: config } = useQuery(configQuery)
const style = computed(() => config.value?.strip)

const shown = ref(props.strip.values.length)
const shrink = ref(1)
const root = ref<HTMLElement | null>(null)

const parts = computed(() => style.value && arrangeStrip(props.strip, style.value, shown.value))
const total = (days: { grow: number }[]) => days.reduce((sum, d) => sum + d.grow, 0)

const spills = () =>
  [...(root.value?.querySelectorAll<HTMLElement>('.day') ?? [])].some((el) => {
    const text = el.firstElementChild as HTMLElement | null
    if (!text) return false
    const pad = parseFloat(getComputedStyle(el).paddingLeft) + parseFloat(getComputedStyle(el).paddingRight)
    return text.offsetWidth > el.clientWidth - pad + 0.5
  })
let pass = 0
async function fit() {
  const mine = ++pass
  shown.value = props.strip.values.length
  shrink.value = 1
  await nextTick()
  while (mine === pass && spills() && shown.value > 1) {
    shown.value--
    await nextTick()
  }
  while (mine === pass && spills() && shrink.value > 0.5) {
    shrink.value -= 0.1
    await nextTick()
  }
}

let width = 0
const observer = new ResizeObserver(([entry]) => {
  if (!entry || entry.contentRect.width === width) return
  width = entry.contentRect.width
  void fit()
})
watch(root, (el, old) => {
  if (old) observer.unobserve(old)
  if (el) observer.observe(el)
})
onUnmounted(() => observer.disconnect())
watch([() => props.strip, style], () => void fit(), { deep: true })
</script>

<template>
  <div v-if="style && parts" ref="root" class="strip" :class="[`look-${style.look}`, `weight-${style.weight}`, `side-${style.side}`]" :style="{ '--shrink': shrink }">
    <span
      class="day today"
      :class="`s-${parts.today.state}`"
      :style="{ flexGrow: parts.today.grow }"
      role="button"
      tabindex="0"
      :aria-label="t('card.report')"
      @click.stop="emit('report')"
      @keydown.enter.stop="emit('report')"
      @keydown.space.prevent.stop="emit('report')"
    ><span>{{ parts.today.text }}</span></span>
    <div class="past" :style="{ flexGrow: total(parts.groups.flat()) }">
      <div
        v-for="(group, i) in parts.groups"
        :key="i"
        class="group"
        :class="style.look === 'blend' && `s-${group[0]!.state}`"
        :style="{ flexGrow: total(group) }"
      >
        <span v-for="(day, j) in group" :key="j" class="day" :class="`s-${day.state}`" :style="{ flexGrow: day.grow }"><span>{{ day.text }}</span></span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.strip {
  display: flex;
  align-items: center;
  gap: 4px;
  width: 100%;
  opacity: 0.8;
  font-family: 'Space Grotesk', ui-sans-serif, sans-serif;
  font-weight: 600;
}
.weight-thick {
  --bw: 2.4px;
}
.weight-thin {
  --bw: 1.2px;
}
.past,
.group {
  display: flex;
  align-items: center;
  flex: 1 1 0;
  min-width: 0;
}
.past {
  align-self: flex-end;
  height: calc(26px + var(--edge-b));
  margin-bottom: calc(-1 * var(--edge-b));
  gap: 2px;
}
.side-right .today {
  order: 1;
  margin-right: calc(-1 * var(--edge-x));
  border-right-width: 0;
  border-radius: 9px 0 0 0;
}
.side-left .today {
  margin-left: calc(-1 * var(--edge-x));
  border-left-width: 0;
  border-radius: 0 9px 0 0;
}
.day {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 1 1 0;
  min-width: 0;
  height: 18px;
  padding: 0 3px;
  white-space: nowrap;
  font-size: calc(9px * var(--shrink));
  color: var(--ink);
  background: var(--bg);
  border: 0 solid var(--line);
}
.today {
  position: relative;
  align-self: flex-end;
  height: calc(26px + var(--edge-b));
  margin-bottom: calc(-1 * var(--edge-b));
  padding: 0 5px;
  font-size: calc(13.5px * var(--shrink));
  border-width: var(--bw);
  border-bottom-width: 0;
  cursor: pointer;
}
.today::after {
  content: '';
  position: absolute;
  right: 0;
  bottom: 0;
  left: 0;
  height: max(100%, 44px);
}
.today:focus-visible {
  outline: 2px solid var(--color-indigo-600);
  outline-offset: -2px;
}
@media (hover: hover) {
  .today {
    transition: filter 0.15s;
  }
  .today:hover {
    filter: brightness(0.88) saturate(1.4);
  }
}
.look-cells .group .day {
  border-width: var(--bw);
  border-radius: 5px;
}
.look-thin .group .day {
  border-width: var(--bw);
  margin-left: calc(-1 * var(--bw));
}
.look-thin .group .day:first-child {
  margin-left: 0;
  border-radius: 6.4px 0 0 6.4px;
}
.look-thin .group .day:last-child {
  border-radius: 0 6.4px 6.4px 0;
}
.look-thin .group .day:only-child {
  border-radius: 6.4px;
}
.look-blend .group {
  height: 18px;
  border: var(--bw) solid var(--line);
  border-radius: 6.4px;
  background: var(--bg);
}
.look-blend .group .day {
  height: 100%;
  background: none;
}
.s-good,
.s-good-carry {
  --bg: linear-gradient(135deg, var(--color-emerald-100) 0%, var(--color-emerald-200) 100%);
  --line: var(--color-emerald-400);
  --ink: var(--color-emerald-800);
}
.s-good-carry {
  opacity: 0.5;
  border-style: dashed;
}
.look-blend .group .s-good-carry {
  opacity: 1;
}
.s-logged {
  --bg: var(--color-indigo-100);
  --line: var(--color-indigo-300);
  --ink: var(--color-indigo-800);
}
.s-warning,
.s-pending {
  --bg: var(--color-amber-200);
  --line: var(--color-amber-400);
  --ink: var(--color-amber-800);
}
.s-danger {
  --bg: var(--color-red-200);
  --line: var(--color-red-400);
  --ink: var(--color-red-800);
}
.s-none {
  --bg: var(--color-gray-100);
  --line: var(--color-gray-300);
  --ink: var(--color-gray-500);
}
.s-blue {
  --bg: var(--color-blue-100);
  --line: var(--color-blue-300);
  --ink: var(--color-blue-800);
}
.s-purple {
  --bg: var(--color-purple-100);
  --line: var(--color-purple-300);
  --ink: var(--color-purple-800);
}
</style>
