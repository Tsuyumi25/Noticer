<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query'
import { House, ListChecks, Palette, Plus } from 'lucide-vue-next'
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { arranging } from '../arranging.ts'
import CardBoard from '../components/CardBoard.vue'
import CardBuilderSheet, { type CardBuilderDraft } from '../components/CardBuilderSheet.vue'
import CheckinSheet, { type CheckinDraft, type SheetCard } from '../components/CheckinSheet.vue'
import EventEditor, { type EditorDraft } from '../components/EventEditor.vue'
import LayoutPanel from '../components/LayoutPanel.vue'
import RecentPanel from '../components/RecentPanel.vue'
import ReviewSheet from '../components/ReviewSheet.vue'
import ProductivityCard from '../components/ProductivityCard.vue'
import SleepCard from '../components/SleepCard.vue'
import StyleSheet from '../components/StyleSheet.vue'
import WaterCard from '../components/WaterCard.vue'
import TodoSide from '../components/TodoSide.vue'
import TodoPicker, { type TodoPickerDraft } from '../components/TodoPicker.vue'
import { t } from '../i18n/index.ts'
import { configQuery, dashboardQuery } from '../queries.ts'
import { cornerShown, onTodo } from '../todoSide.ts'
import { useReopenable } from '../undo.ts'
import { isDesktop } from '../viewport.ts'
import type { ConflictEvent } from '../versions.ts'

const { target: opened, draft: openedDraft, close: closeOpened } = useReopenable<SheetCard, CheckinDraft>()
const { target: editing, draft: editingDraft, close: closeEditing } = useReopenable<ConflictEvent, EditorDraft>()

const { data, isPending, isError } = useQuery({ ...dashboardQuery, refetchInterval: 60_000 })
const { data: config } = useQuery(configQuery)

const route = useRoute()
const router = useRouter()
const reviewing = computed(() => (typeof route.query.review === 'string' ? route.query.review : null))
const reviewDocked = ref(false)
watch(reviewing, (id, before) => {
  if (id === null || before) return
  reviewDocked.value = isDesktop.value
  if (reviewDocked.value) arranging.value = false
}, { immediate: true })
watch(arranging, (on) => on && reviewing.value && closeReview())
watch(isDesktop, (desktop) => desktop || (reviewDocked.value = false))
const isSleep = (id: string) => id === data.value?.sleep?.sleepCard.id || id === data.value?.sleep?.wakeCard.id
const openReview = (cardId: string) => (reviewing.value ? router.replace({ query: { review: cardId } }) : router.push({ query: { review: cardId } }))
function closeReview() {
  if (window.history.state?.back) router.back()
  else router.replace({ query: {} })
}

const { target: building, draft: buildingDraft, close: closeBuilding } = useReopenable<true, CardBuilderDraft>()
const { target: picking, draft: pickingDraft, close: closePicking } = useReopenable<true, TodoPickerDraft>()
onMounted(() => (cornerShown.value = true))
onUnmounted(() => (cornerShown.value = false))
const styling = ref(false)
const styleRoom = ref(0)
const home = ref<HTMLElement | null>(null)
async function openStyle() {
  styling.value = true
  await nextTick()
  const card = home.value?.querySelector('.strip')?.closest('.card')
  if (card) window.scrollTo({ top: card.getBoundingClientRect().top + window.scrollY - 12, behavior: 'smooth' })
}
function closeStyle() {
  styling.value = false
  styleRoom.value = 0
}
</script>

<template>
  <div v-if="isDesktop" class="dashboard flex h-full gap-3.5 p-3.5">
    <div class="home-image" aria-hidden="true" />
    <main class="relative min-w-0 flex-[7] overflow-hidden">
      <p v-if="isPending" class="p-6 text-center text-white/80">{{ t('common.loading') }}</p>
      <p v-else-if="isError" class="p-6 text-center text-white">{{ t('common.loadFailed') }}</p>
      <CardBoard v-else-if="data && config" :class="{ invisible: onTodo }" :dashboard="data" :layout="config.layout" @open="opened = $event" @review="openReview" />
      <TodoSide v-if="onTodo && data" class="absolute inset-0" :todo="data.todo" :now="data.now" @open="opened = $event" />
      <button v-if="onTodo && data" class="side-switch absolute right-4 bottom-[84px]" :aria-label="t('todo.new')" @click="picking = true">
        <Plus :size="26" />
      </button>
      <button
        v-if="data && !arranging"
        class="side-switch absolute right-4 bottom-4"
        :aria-label="onTodo ? t('todo.toCards') : t('todo.toTodo')"
        @click="onTodo = !onTodo"
      >
        <House v-if="onTodo" :size="26" /><ListChecks v-else :size="26" />
        <span v-if="!onTodo && data.todo.due" class="count">{{ data.todo.due }}</span>
      </button>
    </main>
    <RecentPanel v-show="!arranging && !(reviewing && reviewDocked)" class="min-w-0 flex-[3]" @edit="editing = $event" />
    <LayoutPanel v-if="arranging && config" class="min-w-0 flex-[3]" :layout="config.layout" />
    <aside v-if="reviewing && reviewDocked" class="relative min-w-0 flex-[3] overflow-hidden rounded-2xl bg-white shadow-lg">
      <ReviewSheet :key="reviewing" :card-id="reviewing" :sleep="isSleep(reviewing)" docked @close="closeReview" />
    </aside>
  </div>
  <div v-else class="dashboard min-h-dvh">
  <div class="home-image" aria-hidden="true" />
  <main
    ref="home"
    class="mx-auto flex max-w-2xl flex-col gap-3 p-3 pb-24"
    :class="{ 'pointer-events-none': styling, invisible: onTodo }"
    :style="styleRoom ? { paddingBottom: `${styleRoom}px` } : undefined"
  >
    <p v-if="isPending" class="p-6 text-center text-white/80">{{ t('common.loading') }}</p>
    <p v-else-if="isError" class="p-6 text-center text-white">{{ t('common.loadFailed') }}</p>
    <template v-else-if="data">
      <template v-if="data.sleep">
        <h2 class="section">{{ t('dashboard.sleep') }}</h2>
        <SleepCard :sleep="data.sleep" @open="opened = $event" @review="openReview" />
      </template>
      <template v-if="data.productivity">
        <h2 class="section">{{ data.productivity.emoji }} {{ data.productivity.name }}</h2>
        <div class="grid grid-cols-2 gap-2">
          <ProductivityCard :card="data.productivity" class="cursor-pointer" @review="openReview(data.productivity.id)" @click="opened = data.productivity" />
        </div>
      </template>
      <template v-if="data.urgent.length">
        <h2 class="section">{{ t('dashboard.urgent') }}</h2>
        <div class="grid grid-cols-2 gap-2">
          <WaterCard v-for="card in data.urgent" :key="card.id" @review="openReview(card.id)" :card="card" class="cursor-pointer" @click="opened = card" />
        </div>
      </template>
      <template v-if="data.others.length">
        <h2 class="section">{{ t('dashboard.others') }}</h2>
        <div class="grid grid-cols-2 gap-2">
          <WaterCard v-for="card in data.others" :key="card.id" @review="openReview(card.id)" :card="card" class="cursor-pointer" @click="opened = card" />
        </div>
      </template>
      <div class="mt-1 grid grid-cols-2 gap-2 rounded-2xl border-2 border-indigo-300 bg-white/95 p-2 shadow-md">
        <button class="flex h-20 flex-col items-center justify-center gap-1 rounded-xl bg-indigo-200 text-sm font-semibold text-indigo-800" @click="building = true">
          <Plus :size="22" />{{ t('settings.addCard') }}
        </button>
        <button class="flex h-20 flex-col items-center justify-center gap-1 rounded-xl bg-indigo-200 text-sm font-semibold text-indigo-800" @click="openStyle">
          <Palette :size="22" />{{ t('home.style') }}
        </button>
      </div>
    </template>
  </main>
  <TodoSide v-if="onTodo && data" class="fixed inset-x-0 top-0 bottom-[calc(64px+env(safe-area-inset-bottom))]" :todo="data.todo" :now="data.now" @open="opened = $event" />
  <button
    v-if="onTodo && data"
    class="side-switch fixed right-4 bottom-[calc(144px+env(safe-area-inset-bottom))]"
    :aria-label="t('todo.new')"
    @click="picking = true"
  >
    <Plus :size="26" />
  </button>
  <button
    v-if="data && !styling"
    class="side-switch fixed right-4 bottom-[calc(76px+env(safe-area-inset-bottom))]"
    :aria-label="onTodo ? t('todo.toCards') : t('todo.toTodo')"
    @click="onTodo = !onTodo"
  >
    <House v-if="onTodo" :size="26" /><ListChecks v-else :size="26" />
    <span v-if="!onTodo && data.todo.due" class="count">{{ data.todo.due }}</span>
  </button>
  </div>
  <CheckinSheet v-if="opened" :key="opened.name" :card="opened" :draft="openedDraft" @close="closeOpened" />
  <EventEditor v-if="editing" :key="editing.id" :event="editing" :draft="editingDraft" @close="closeEditing" />
  <CardBuilderSheet v-if="building" :draft="buildingDraft" @close="closeBuilding" />
  <TodoPicker v-if="picking" :draft="pickingDraft" @close="closePicking" />
  <StyleSheet v-if="styling" @height="styleRoom = $event" @close="closeStyle" />
  <ReviewSheet v-if="reviewing && !reviewDocked" :key="reviewing" :card-id="reviewing" :sleep="isSleep(reviewing)" @close="closeReview" />
</template>

<style scoped>
.dashboard {
  background: var(--home-background);
}
.section {
  margin-bottom: -4px;
  padding: 0 0.25rem;
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--home-ink);
}
.side-switch {
  z-index: 6;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 56px;
  height: 56px;
  border-radius: 18px;
  border: 2px solid var(--color-indigo-300);
  background: rgb(255 255 255 / 0.95);
  color: var(--color-indigo-700);
  box-shadow: 0 4px 12px rgb(0 0 0 / 0.15);
}
.side-switch .count {
  position: absolute;
  top: -4px;
  right: -4px;
  min-width: 20px;
  height: 20px;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--color-red-500);
  color: white;
  font-size: 12px;
  font-weight: 700;
  line-height: 20px;
  text-align: center;
}
</style>
