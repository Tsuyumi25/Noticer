<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { GripVertical } from 'lucide-vue-next'
import Sortable from 'sortablejs'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { api } from '../../api.ts'
import { t } from '../../i18n/index.ts'
import { configQuery } from '../../queries.ts'
import { pluginChoices, settingsBody, type PluginChoice } from './plugins.ts'

/**
 * Which inputs this card's record screen carries, and in what order; every change is saved at once. A row moves by
 * dragging its handle; a tap on the handle offers the same moves as buttons, for whoever cannot drag.
 */
const props = defineProps<{ cardId: string }>()

const { data: config } = useQuery(configQuery)
const rows = ref<PluginChoice[]>([])
watch(
  config,
  (c) => {
    const card = c?.cards.find((k) => k.id === props.cardId)
    if (c && card) rows.value = pluginChoices({ questions: c.factInputs, facts: card.facts ?? [], sheet: card.sheet })
  },
  { immediate: true },
)

const queryClient = useQueryClient()
const save = useMutation({
  mutationFn: async (next: PluginChoice[]) => {
    const res = await api.cards[':cardId'].sheet.$put({ param: { cardId: props.cardId }, json: settingsBody(next) })
    if (!res.ok) throw new Error(t('sheet.saveFailed', { status: res.status }))
  },
  onSuccess: async () => {
    await queryClient.invalidateQueries({ queryKey: ['config'] })
    await queryClient.invalidateQueries({ queryKey: ['cardInputs', props.cardId] })
  },
})

function apply(next: PluginChoice[]) {
  rows.value = next
  save.mutate(next)
}

function moveTo(from: number, to: number) {
  menu.value = null
  if (to === from || to < 0 || to >= rows.value.length) return
  const next = [...rows.value]
  next.splice(to, 0, ...next.splice(from, 1))
  apply(next)
}

const toggle = (at: number) => apply(rows.value.map((row, i) => (i === at ? { ...row, on: !row.on } : row)))

/** The row whose moves are showing, and where its handle sits on screen. */
const menu = ref<{ at: number; x: number; y: number; up: boolean } | null>(null)
let justDragged = false
/** The moves hang under the handle, or over it when the handle sits in the lower half of the screen. */
function tapHandle(at: number, e: MouseEvent) {
  if (justDragged) return
  if (menu.value?.at === at) return void (menu.value = null)
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const up = r.top + r.height / 2 > window.innerHeight / 2
  menu.value = { at, x: r.left, y: up ? window.innerHeight - r.top : r.bottom, up }
}

const list = ref<HTMLElement | null>(null)
let sortable: Sortable | undefined
onMounted(() => {
  sortable = Sortable.create(list.value!, {
    handle: '[data-handle]',
    animation: 150,
    touchStartThreshold: 5,
    ghostClass: 'row-ghost',
    onStart: () => (menu.value = null),
    onEnd(e) {
      // Put the DOM back and let Vue render the new order from data.
      e.item.remove()
      e.from.insertBefore(e.item, e.from.children[e.oldIndex!] ?? null)
      justDragged = true
      setTimeout(() => (justDragged = false))
      moveTo(e.oldIndex!, e.newIndex!)
    },
  })
})
onBeforeUnmount(() => sortable?.destroy())

const error = computed(() => save.error.value?.message ?? '')
</script>

<template>
  <div class="px-4 pb-2">
    <p v-if="error" class="mb-2 text-sm text-red-600">{{ error }}</p>
    <ul ref="list" class="rounded-xl border border-zinc-200">
      <li v-for="(row, i) in rows" :key="row.id" class="relative flex items-center gap-1 border-zinc-100 py-1.5 pr-2 not-first:border-t">
        <button
          data-handle
          class="flex h-11 w-11 shrink-0 cursor-grab items-center justify-center text-zinc-400"
          :class="{ 'text-indigo-600': menu?.at === i }"
          :aria-label="t('sheet.moveRow', { name: row.name })"
          :aria-expanded="menu?.at === i"
          @click="tapHandle(i, $event)"
        >
          <GripVertical :size="20" />
        </button>
        <span class="min-w-0 flex-1 truncate" :class="{ 'text-zinc-400': !row.on }">{{ row.name }}</span>
        <span v-if="row.fixed" class="flex h-11 items-center px-2 text-xs text-zinc-400">{{ t('sheet.alwaysOn') }}</span>
        <button v-else class="flex h-11 w-14 items-center justify-center" role="switch" :aria-checked="row.on" :aria-label="row.name" @click="toggle(i)">
          <span class="switch" :class="{ on: row.on }" />
        </button>
      </li>
    </ul>
    <Teleport to="body">
      <div v-if="menu" class="fixed inset-0 z-[70]" @click.self="menu = null">
        <div class="moves" role="menu" :style="{ left: `${menu.x}px`, [menu.up ? 'bottom' : 'top']: `${menu.y}px` }">
          <button role="menuitem" :disabled="menu.at === 0" @click="moveTo(menu.at, 0)">{{ t('sheet.moveTop') }}</button>
          <button role="menuitem" :disabled="menu.at === 0" @click="moveTo(menu.at, menu.at - 1)">{{ t('tags.moveUp') }}</button>
          <button role="menuitem" :disabled="menu.at === rows.length - 1" @click="moveTo(menu.at, menu.at + 1)">{{ t('tags.moveDown') }}</button>
          <button role="menuitem" :disabled="menu.at === rows.length - 1" @click="moveTo(menu.at, rows.length - 1)">{{ t('sheet.moveBottom') }}</button>
        </div>
      </div>
    </Teleport>
  </div>
</template>

<style scoped>
.row-ghost {
  opacity: 0.35;
}
/* The moves a tap on a handle offers, beside that handle and over everything else. */
.moves {
  position: fixed;
  display: flex;
  min-width: 11rem;
  flex-direction: column;
  padding: 4px;
  border: 1px solid var(--color-zinc-200);
  border-radius: 12px;
  background: var(--color-white);
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.12);
}
.moves button {
  height: 44px;
  padding: 0 12px;
  border-radius: 8px;
  text-align: left;
}
.moves button:disabled {
  color: var(--color-zinc-300);
}
.switch {
  position: relative;
  width: 44px;
  height: 26px;
  flex: none;
  border-radius: 13px;
  background: var(--color-zinc-200);
  transition: background 0.2s;
}
.switch::after {
  content: '';
  position: absolute;
  top: 3px;
  left: 3px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--color-white);
  box-shadow: 0 1px 2px rgb(0 0 0 / 0.2);
  transition: left 0.2s;
}
.switch.on {
  background: var(--color-indigo-600);
}
.switch.on::after {
  left: 21px;
}
</style>
