<script lang="ts">
let scrolled = 0
</script>

<script setup lang="ts">
import { Plus } from 'lucide-vue-next'
import { onMounted, ref } from 'vue'
import type { CardModel, TodoList } from 'server/dashboard'
import { t, tn } from '../i18n/index.ts'
import { ACCENT, BACKGROUND } from '../status.ts'

const props = defineProps<{ todo: TodoList; now: number }>()
const emit = defineEmits<{ open: [card: CardModel]; add: [] }>()

const DAY = 86400

function since(card: CardModel): string {
  if (card.lastAt === null) return t('todo.never')
  const days = Math.floor((props.now - card.lastAt) / DAY)
  return days < 1 ? t('todo.today') : tn('todo.ago', days)
}

function pressure(card: CardModel): string | null {
  if (card.mode !== 'late' || card.nowHours === null || card.maxHours === null) return null
  const left = (card.maxHours - card.nowHours) / 24
  if (card.status === 'danger') return tn('todo.over', Math.max(1, Math.floor(-left)))
  if (card.status === 'warning') return tn('todo.redIn', Math.max(1, Math.ceil(left)))
  return null
}

const list = ref<HTMLElement | null>(null)
onMounted(() => list.value?.scrollTo({ top: scrolled }))
const remember = (e: Event) => (scrolled = (e.target as HTMLElement).scrollTop)
</script>

<template>
  <section ref="list" class="overflow-y-auto overscroll-contain" @scroll="remember">
    <div class="mx-auto flex min-h-[calc(100%+1px)] max-w-2xl flex-col gap-3 p-3 pb-24">
      <h2 class="section">{{ t('todo.title') }}</h2>
      <ul class="overflow-hidden rounded-2xl bg-white shadow-sm">
        <li v-for="card in todo.listed" :key="card.id" class="flex min-h-16 items-center gap-3 border-b border-zinc-100 py-2 pr-2 pl-3 last:border-b-0">
          <span
            class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-xl"
            :style="{ background: BACKGROUND[card.status], boxShadow: `inset 0 0 0 2px ${ACCENT[card.status]}` }"
          >
            {{ card.emoji }}
          </span>
          <span class="min-w-0 flex-1">
            <span class="block truncate font-semibold">{{ card.name }}</span>
            <span class="block truncate text-sm text-zinc-500">
              {{ since(card) }}<template v-if="pressure(card)"> · {{ pressure(card) }}</template>
            </span>
          </span>
          <button class="h-11 min-w-11 shrink-0 rounded-xl bg-indigo-50 px-4 font-semibold text-indigo-700" @click="emit('open', card)">
            {{ t('todo.record') }}
          </button>
        </li>
        <li v-if="!todo.listed.length" class="px-4 py-6 text-center text-zinc-400">{{ t('todo.empty') }}</li>
      </ul>
      <button class="flex h-12 items-center justify-center gap-1.5 rounded-2xl bg-white/95 font-semibold text-indigo-700 shadow-sm" @click="emit('add')">
        <Plus :size="20" />{{ t('todo.add') }}
      </button>
    </div>
  </section>
</template>

<style scoped>
.section {
  margin-bottom: -4px;
  padding: 0 0.25rem;
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--home-ink);
}
</style>
