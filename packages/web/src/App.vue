<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query'
import { BookOpen, House, Plus, Settings, Settings2, Timer } from 'lucide-vue-next'
import { ref, type Component } from 'vue'
import { useRoute } from 'vue-router'
import { useAppearance } from './appearance.ts'
import { arranging } from './arranging.ts'
import QuickNoteSheet, { type QuickNoteDraft } from './components/QuickNoteSheet.vue'
import UndoBar from './components/UndoBar.vue'
import { t, type MessageKey } from './i18n/index.ts'
import { conflictsQuery } from './queries.ts'
import { dayKey, parseDayKey, sameTimeOn } from './time.ts'
import { useReopenable } from './undo.ts'
import { clockText, useTimer } from './timer.ts'
import { isDesktop } from './viewport.ts'

const { data: conflicts } = useQuery(conflictsQuery)
useAppearance()
const { running: timing, elapsed } = useTimer()
/** A tab's words; the timer's tab shows the time while it runs. */
const tabText = (tab: Tab) => (tab.to === '/timer' && timing.value ? clockText(elapsed.value) : t(tab.label))

type Tab = { to: string; icon: Component; label: MessageKey }
const tabs: Tab[] = [
  { to: '/', icon: House, label: 'nav.home' },
  { to: '/journal', icon: BookOpen, label: 'nav.journal' },
  { to: '/timer', icon: Timer, label: 'nav.timer' },
  { to: '/settings', icon: Settings, label: 'nav.settings' },
]
const { target: quickNote, draft: quickNoteDraft, close: closeQuickNote } = useReopenable<true, QuickNoteDraft>()

// On a past day of the journal, a note starts at that day's version of now: what you add there fills in that day.
const route = useRoute()
const quickNoteAt = ref<number | undefined>()
function openQuickNote() {
  const day = route.path === '/journal' ? parseDayKey(route.query.day) : null
  const now = Date.now()
  quickNoteAt.value = day && dayKey(day) < dayKey(new Date(now)) ? sameTimeOn(day, now) : undefined
  quickNote.value = true
}
</script>

<template>
  <div :class="isDesktop ? 'flex h-dvh flex-col' : ''">
    <header v-if="isDesktop" class="flex h-14 shrink-0 items-center gap-1 border-b border-zinc-200 bg-white px-4">
      <span class="mr-4 text-base font-bold">💧 Noticer</span>
      <RouterLink
        v-for="tab in tabs"
        :key="tab.to"
        :to="tab.to"
        class="flex h-11 items-center gap-2 rounded-lg px-3 text-sm text-zinc-600 hover:bg-zinc-100"
        exact-active-class="!bg-indigo-50 !text-indigo-700 font-semibold"
      >
        <span class="relative">
          <component :is="tab.icon" :size="18" />
          <span
            v-if="tab.to === '/journal' && conflicts?.length"
            class="absolute -top-1.5 left-3 h-4 min-w-4 rounded-full bg-amber-500 px-1 text-center text-[10.5px] leading-4 font-bold text-white"
          >
            {{ conflicts.length }}
          </span>
        </span>
        <span :class="{ 'text-indigo-700 tabular-nums': tab.to === '/timer' && timing }">{{ tabText(tab) }}</span>
      </RouterLink>
      <span class="flex-1" />
      <button
        v-if="route.path === '/'"
        class="mr-1 flex h-11 items-center gap-2 rounded-lg px-3 text-sm"
        :class="arranging ? 'bg-indigo-50 font-semibold text-indigo-700' : 'text-zinc-600 hover:bg-zinc-100'"
        :aria-pressed="arranging"
        @click="arranging = !arranging"
      >
        <Settings2 :size="18" />{{ t('layout.title') }}
      </button>
      <button class="flex h-11 items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 text-sm font-semibold text-white" @click="openQuickNote">
        <Plus :size="18" />{{ t('nav.quickNote') }}
      </button>
    </header>
    <div :class="isDesktop ? 'min-h-0 flex-1 overflow-y-auto' : 'min-h-dvh pb-[calc(64px+env(safe-area-inset-bottom))]'">
      <RouterView />
    </div>
  </div>
  <nav
    v-if="!isDesktop"
    class="fixed inset-x-0 bottom-0 z-10 flex border-t border-zinc-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
  >
    <RouterLink
      v-for="tab in tabs"
      :key="tab.to"
      :to="tab.to"
      class="flex h-16 flex-1 flex-col items-center justify-center gap-1 text-xs text-zinc-500"
      exact-active-class="!text-indigo-600 font-semibold"
    >
      <span class="relative">
        <component :is="tab.icon" :size="22" />
        <span
          v-if="tab.to === '/journal' && conflicts?.length"
          class="absolute -top-1.5 left-4 h-4 min-w-4 rounded-full bg-amber-500 px-1 text-center text-[10.5px] leading-4 font-bold text-white"
        >
          {{ conflicts.length }}
        </span>
      </span>
      <span :class="{ 'font-semibold text-indigo-600 tabular-nums': tab.to === '/timer' && timing }">{{ tabText(tab) }}</span>
    </RouterLink>
    <span class="my-3 w-px shrink-0 bg-zinc-200" />
    <div class="flex h-16 shrink-0 items-center px-4">
      <button
        class="flex h-12 items-center gap-1.5 rounded-full bg-indigo-600 px-4 text-sm font-semibold text-white shadow-md shadow-indigo-600/30"
        @click="openQuickNote"
      >
        <Plus :size="22" />{{ t('nav.quickNote') }}
      </button>
    </div>
  </nav>
  <QuickNoteSheet v-if="quickNote" :at="quickNoteAt" :draft="quickNoteDraft" @close="closeQuickNote" />
  <UndoBar />
</template>
