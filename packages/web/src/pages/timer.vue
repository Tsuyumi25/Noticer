<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { ChevronLeft, Eye, EyeOff, Minus, Play, Plus, SlidersHorizontal, Square } from 'lucide-vue-next'
import { computed, ref } from 'vue'
import { PRODUCTIVITY_CARD } from 'server/productivity'
import { api } from '../api.ts'
import ValuePad from '../components/ValuePad.vue'
import { refetchAfterEventWrite } from '../eventWrites.ts'
import { t } from '../i18n/index.ts'
import { configQuery } from '../queries.ts'
import { clock } from '../time.ts'
import { clockText, useTimer } from '../timer.ts'
import { offerUndo } from '../undo.ts'
import { isDesktop } from '../viewport.ts'

/** How far one tap moves a running timer's start back, for a start that was forgotten. */
const EARLIER_S = 300

const queryClient = useQueryClient()
const { running, elapsed } = useTimer()
const { data: config } = useQuery(configQuery)
const { data: cards } = useQuery({
  queryKey: ['cards'],
  queryFn: async () => {
    const res = await api.cards.$get()
    if (!res.ok) throw new Error(`cards: ${res.status}`)
    return res.json()
  },
})
const timeable = computed(() => (cards.value ?? []).filter((c) => !c.builtin && c.id !== PRODUCTIVITY_CARD))
const cardOf = (id: string) => cards.value?.find((c) => c.id === id)

// ---------- which cards the timer offers ----------
const choosingCards = ref(false)
const hiddenCards = computed(() => new Set(config.value?.timer.hiddenCards ?? []))
const shownCards = computed(() => timeable.value.filter((c) => !hiddenCards.value.has(c.id)))
/** Saves go one after another, so quick taps land in the order they were made; the grid itself changes at once. */
let saving = Promise.resolve()
function toggleCard(id: string) {
  const hidden = new Set(hiddenCards.value)
  if (hidden.has(id)) hidden.delete(id)
  else hidden.add(id)
  const list = timeable.value.map((c) => c.id).filter((k) => hidden.has(k))
  queryClient.setQueryData(configQuery.queryKey, (old: typeof config.value) => old && { ...old, timer: { ...old.timer, hiddenCards: list } })
  saving = saving
    .then(async () => {
      const res = await api.timer.cards.$put({ json: { hidden: list } })
      if (!res.ok) throw new Error(`timer cards: ${res.status}`)
    })
    .catch(() => queryClient.invalidateQueries({ queryKey: ['config'] }))
}
async function doneChoosing() {
  choosingCards.value = false
  await saving
  await queryClient.invalidateQueries({ queryKey: ['config'] })
}
/** What a timer times, as one line: the card, then the tags picked for it. */
const whatOf = (r: { cardId: string; tags: string[] }) => [cardOf(r.cardId)?.name ?? r.cardId, ...r.tags].join(' · ')

// ---------- picking what to time ----------
const picked = ref<string | null>(null)
const chosen = ref<string[]>([])
function pickCard(id: string | null) {
  picked.value = id
  chosen.value = []
}
function toggle(tag: string) {
  chosen.value = chosen.value.includes(tag) ? chosen.value.filter((x) => x !== tag) : [...chosen.value, tag]
}
const { data: pickedTags } = useQuery({
  queryKey: computed(() => ['cardTags', picked.value]),
  enabled: computed(() => picked.value !== null),
  queryFn: async () => {
    const res = await api.cards[':cardId'].tags.$get({ param: { cardId: picked.value! } })
    if (!res.ok) throw new Error(`card tags: ${res.status}`)
    return res.json()
  },
})
/** The card's groups as its record screen shows them, without its own tag and the ones it hides. */
const groups = computed(() => {
  const data = pickedTags.value
  if (!data) return []
  const hidden = new Set([data.root, ...data.hidden])
  return data.groups.map((g) => ({ ...g, tags: g.tags.filter((x) => !hidden.has(x.label)) })).filter((g) => g.tags.length > 0)
})

const refetchTimer = () => queryClient.invalidateQueries({ queryKey: ['timer'] })
const start = useMutation({
  mutationFn: async (body: { cardId: string; tags: string[]; startedAt?: number }) => {
    const res = await api.timer.$post({ json: body })
    if (!res.ok) throw new Error(`timer: ${res.status}`)
  },
  onSuccess: () => {
    pickCard(null)
    return refetchTimer()
  },
})
const earlier = useMutation({
  mutationFn: async () => {
    const res = await api.timer.$put({ json: { startedAt: running.value!.startedAt - EARLIER_S } })
    if (!res.ok) throw new Error(`timer: ${res.status}`)
  },
  onSuccess: refetchTimer,
})

// ---------- stopping ----------
/** The moment 停 was pressed and the seconds it records, until it is recorded or dropped. */
const stopped = ref<{ endedAt: number; seconds: number } | null>(null)
const minutes = computed(() => Math.floor((stopped.value?.seconds ?? 0) / 60))
const typing = ref(false)
const error = ref('')

function stop() {
  const r = running.value
  if (!r) return
  const endedAt = Math.floor(Date.now() / 1000)
  stopped.value = { endedAt, seconds: endedAt - r.startedAt }
  typing.value = false
  error.value = ''
}
/** Setting the minutes by hand records exactly that many. */
function setMinutes(n: number) {
  if (stopped.value) stopped.value.seconds = Math.max(0, n) * 60
}
const spoken = computed(() => {
  const r = running.value
  const s = stopped.value
  if (!r || !s) return ''
  const total = s.endedAt - r.startedAt
  return t('timer.span', { from: clock(r.startedAt * 1000), to: clock(s.endedAt * 1000), m: Math.floor(total / 60), s: total % 60 })
})

const record = useMutation({
  mutationFn: async () => {
    const s = stopped.value!
    const res = await api.timer.stop.$post({ json: { seconds: s.seconds, endedAt: s.endedAt } })
    if (!res.ok) throw new Error(t('timer.failed', { status: res.status }))
  },
  onSuccess: async () => {
    stopped.value = null
    refetchAfterEventWrite(queryClient)
    await refetchTimer()
  },
  onError: (e) => (error.value = e.message),
})
const drop = useMutation({
  mutationFn: async () => {
    const r = running.value!
    const res = await api.timer.$delete()
    if (!res.ok) throw new Error(`timer: ${res.status}`)
    return r
  },
  onSuccess: async (r) => {
    stopped.value = null
    await refetchTimer()
    offerUndo(t('undo.timer', { what: whatOf(r) }), () => start.mutate({ cardId: r.cardId, tags: r.tags, startedAt: r.startedAt }))
  },
})
</script>

<template>
  <div class="mx-auto flex max-w-xl flex-col px-4" :class="isDesktop ? 'min-h-full pb-6' : 'min-h-[calc(100dvh-64px-env(safe-area-inset-bottom))]'">
    <template v-if="running">
      <div class="flex flex-1 flex-col items-center justify-center gap-3 text-center">
        <p class="text-lg font-semibold">{{ cardOf(running.cardId)?.emoji }} {{ whatOf(running) }}</p>
        <p class="text-7xl font-bold text-indigo-700 tabular-nums">{{ clockText(elapsed) }}</p>
        <p class="text-zinc-500">{{ t('timer.since', { time: clock(running.startedAt * 1000) }) }}</p>
        <div class="mt-6 flex w-full max-w-xs flex-col gap-3">
          <button class="flex h-14 items-center justify-center gap-2 rounded-2xl bg-indigo-600 text-lg font-semibold text-white" @click="stop">
            <Square :size="18" fill="currentColor" />{{ t('timer.stop') }}
          </button>
          <button class="h-12 rounded-2xl bg-zinc-100 font-semibold" :disabled="earlier.isPending.value" @click="earlier.mutate()">
            {{ t('timer.earlier', { n: EARLIER_S / 60 }) }}
          </button>
        </div>
      </div>
    </template>

    <template v-else-if="picked">
      <div class="flex h-14 shrink-0 items-center gap-1">
        <button class="-ml-2 flex h-11 w-11 items-center justify-center" :aria-label="t('common.close')" @click="pickCard(null)"><ChevronLeft :size="26" /></button>
        <h1 class="text-lg font-semibold">{{ cardOf(picked)?.emoji }} {{ cardOf(picked)?.name }}</h1>
      </div>
      <div class="flex-1 pb-4">
        <template v-for="g in groups" :key="g.name">
          <h4 class="gtitle" :style="{ borderLeftColor: g.color }">{{ g.name }}</h4>
          <div class="chips mb-4">
            <button v-for="x in g.tags" :key="x.label" class="chip" :class="{ on: chosen.includes(x.label) }" :aria-pressed="chosen.includes(x.label)" @click="toggle(x.label)">
              <span v-if="x.emoji" class="emoji">{{ x.emoji }}</span>{{ x.label }}
            </button>
          </div>
        </template>
      </div>
      <div class="sticky bottom-[calc(64px+env(safe-area-inset-bottom))] -mx-4 bg-white/95 px-4 py-3 backdrop-blur" :class="{ 'bottom-0': isDesktop }">
        <button
          class="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-indigo-600 text-lg font-semibold text-white"
          :disabled="start.isPending.value"
          @click="start.mutate({ cardId: picked, tags: chosen })"
        >
          <Play :size="18" fill="currentColor" />{{ t('timer.start') }}
        </button>
      </div>
    </template>

    <template v-else>
      <div class="flex h-14 items-center">
        <h1 class="flex-1 text-lg font-semibold">{{ t('nav.timer') }}</h1>
        <button v-if="choosingCards" class="h-11 rounded-lg px-3 font-semibold text-indigo-600" @click="doneChoosing">{{ t('common.done') }}</button>
        <button v-else class="-mr-2 flex h-11 w-11 items-center justify-center text-zinc-500" :aria-label="t('timer.cards')" @click="choosingCards = true">
          <SlidersHorizontal :size="20" />
        </button>
      </div>
      <div v-if="choosingCards" class="grid grid-cols-3 gap-2">
        <button
          v-for="c in timeable"
          :key="c.id"
          class="tile relative"
          :class="{ off: hiddenCards.has(c.id) }"
          :aria-pressed="!hiddenCards.has(c.id)"
          @click="toggleCard(c.id)"
        >
          <component :is="hiddenCards.has(c.id) ? EyeOff : Eye" :size="16" class="absolute top-2 right-2" />
          <span class="text-2xl">{{ c.emoji }}</span><span class="truncate text-sm">{{ c.name }}</span>
        </button>
      </div>
      <div v-else class="grid grid-cols-3 gap-2">
        <button v-for="c in shownCards" :key="c.id" class="tile" @click="pickCard(c.id)">
          <span class="text-2xl">{{ c.emoji }}</span><span class="truncate text-sm">{{ c.name }}</span>
        </button>
      </div>
    </template>
  </div>

  <div v-if="stopped && running" class="fixed inset-0 z-30 flex items-end justify-center bg-black/30" :class="{ 'items-center': isDesktop }" @click.self="stopped = null">
    <div class="w-full max-w-md rounded-t-2xl bg-white pb-[env(safe-area-inset-bottom)]" :class="{ 'rounded-2xl': isDesktop }">
      <div class="px-4 pt-4 text-center">
        <p class="font-semibold">{{ cardOf(running.cardId)?.emoji }} {{ whatOf(running) }}</p>
        <p class="text-sm text-zinc-500">{{ spoken }}</p>
      </div>
      <ValuePad
        v-if="typing"
        :unit="t('timer.minutes')"
        :decimals="0"
        :value="minutes"
        :candidates="[]"
        @done="(v) => { if (v !== null) setMinutes(v); typing = false }"
        @cancel="typing = false"
      />
      <template v-else>
        <div class="flex items-center justify-center gap-4 py-4">
          <button class="key" :aria-label="t('timer.less')" @click="setMinutes(minutes - 1)"><Minus :size="22" /></button>
          <button class="min-w-32 text-center text-5xl font-bold text-indigo-700 tabular-nums" @click="typing = true">
            {{ minutes }}<small class="ml-1 text-base font-normal text-zinc-500">{{ t('timer.minutes') }}</small>
          </button>
          <button class="key" :aria-label="t('timer.more')" @click="setMinutes(minutes + 1)"><Plus :size="22" /></button>
        </div>
        <p v-if="error" class="px-4 text-center text-sm text-red-600">{{ error }}</p>
        <div class="grid grid-cols-2 gap-3 p-4">
          <button class="h-12 rounded-xl bg-zinc-100 font-semibold" :disabled="drop.isPending.value" @click="drop.mutate()">{{ t('timer.drop') }}</button>
          <button
            class="h-12 rounded-xl bg-indigo-600 font-semibold text-white disabled:opacity-40"
            :disabled="minutes <= 0 || record.isPending.value"
            @click="record.mutate()"
          >
            {{ t('timer.record') }}
          </button>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 44px;
  padding: 0 12px;
  border: 2px solid var(--color-gray-200);
  border-radius: 12px;
  background: var(--color-white);
  font-size: 0.95rem;
}
.chip .emoji {
  font-size: 1.2rem;
  line-height: 1;
}
.chip.on {
  border-color: var(--color-brand);
  background: var(--color-brand);
  color: var(--color-white);
}
.gtitle {
  margin: 0 0 8px;
  padding-left: 8px;
  border-left: 3px solid;
  font-size: 0.9rem;
  font-weight: 600;
}
.tile {
  display: flex;
  min-height: 76px;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 8px 4px;
  border: 2px solid var(--color-gray-200);
  border-radius: 16px;
  background: var(--color-white);
}
.tile.off {
  border-style: dashed;
  background: transparent;
  color: var(--color-zinc-400);
}
.tile.off > span {
  opacity: 0.45;
}
.key {
  display: flex;
  width: 52px;
  height: 52px;
  align-items: center;
  justify-content: center;
  border-radius: 9999px;
  background: var(--color-zinc-100);
}
</style>
