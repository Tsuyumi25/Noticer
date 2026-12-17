<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { api } from '../api.ts'
import { t } from '../i18n/index.ts'
import { useSheetDrag } from '../sheetDrag.ts'
import { isDesktop } from '../viewport.ts'
import type { Discarded } from '../undo.ts'

/** What a TODO in the making held when it was closed, to bring it back as it was. */
export interface TodoPickerDraft {
  root: string
  tags: string[]
}

/** A reusable TODO is a card on the home's TODO side that counts the records carrying the tags picked here. */
const props = defineProps<{ draft?: TodoPickerDraft }>()
const emit = defineEmits<{ close: [discarded?: Discarded<TodoPickerDraft>] }>()

const { data: start } = useQuery({
  queryKey: ['pure'],
  queryFn: async () => {
    const res = await api.pure.$get()
    if (!res.ok) throw new Error(`pure: ${res.status}`)
    return res.json()
  },
})

const root = ref<string | null>(props.draft?.root ?? null)
const tags = ref<string[]>([...(props.draft?.tags ?? [])])
const chosen = computed(() => new Set(tags.value))

const { data: list } = useQuery({
  queryKey: computed(() => ['rootTags', root.value]),
  enabled: computed(() => root.value !== null),
  queryFn: async () => {
    const res = await api.roots[':tag'].tags.$get({ param: { tag: root.value! } })
    if (!res.ok) throw new Error(`root tags: ${res.status}`)
    return res.json()
  },
})
const groups = computed(() => (list.value?.groups ?? []).filter((g) => g.tags.length > 0))
const tagEmoji = computed(() => new Map(groups.value.flatMap((g) => g.tags.map((x) => [x.label, x.emoji] as const))))
const rootEmoji = computed(() => start.value?.roots.find((r) => r.tag === root.value)?.emoji ?? '')

function pickRoot(tag: string) {
  root.value = root.value === tag ? null : tag
  tags.value = []
}
function toggle(tag: string) {
  tags.value = chosen.value.has(tag) ? tags.value.filter((x) => x !== tag) : [...tags.value, tag]
}

const queryClient = useQueryClient()
const create = useMutation({
  mutationFn: async () => {
    const picked = tags.value
    const res = await api.cards.$post({
      json: {
        name: picked.length ? picked.join('・') : root.value!,
        emoji: (picked.length && tagEmoji.value.get(picked[0]!)) || rootEmoji.value || '📌',
        root: root.value!,
        defaultTags: picked,
        side: 'todo',
        find: picked.length
          ? { match: 'all', blocks: [{ ops: ['any'], layers: [[{ kind: 'tag', op: 'has', tags: picked }]] }] }
          : { match: 'all', blocks: [] },
      },
    })
    if (!res.ok) throw new Error(t('builder.failed', { status: res.status }))
  },
  onSuccess: () => {
    for (const key of ['cards', 'dashboard', 'config', 'pure', 'cardTags']) queryClient.invalidateQueries({ queryKey: [key] })
    leave()
  },
})

let discarded: Discarded<TodoPickerDraft> | undefined
const centered = isDesktop.value
const { sheet, sheetStyle, backdrop, animated, leaving, leave, isLeaveEnd, onTouchStart, onTouchMove, onTouchEnd } = useSheetDrag({
  onRequestClose: requestClose,
  centered,
  onLeft: () => emit('close', discarded),
})
/** Closing never asks: once a kind is chosen, the TODO goes along, to be taken back. */
function requestClose() {
  if (leaving.value) return
  if (root.value !== null) discarded = { message: t('undo.todo'), draft: { root: root.value, tags: tags.value } }
  leave()
}
function onTransitionEnd(e: TransitionEvent) {
  if (isLeaveEnd(e)) emit('close', discarded)
}
function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape') requestClose()
}
onMounted(() => window.addEventListener('keydown', onKeydown))
onUnmounted(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <div class="fixed inset-0 z-50">
      <div class="absolute inset-0 bg-black" :class="{ 'sheet-animated': animated }" :style="{ opacity: backdrop }" @click="centered && requestClose()" />
      <section
        ref="sheet"
        :class="[centered ? 'center-dialog narrow flex-col' : 'full-sheet', { 'sheet-animated': animated }]"
        :style="sheetStyle"
        @touchstart="onTouchStart"
        @touchmove="onTouchMove"
        @touchend="onTouchEnd"
        @touchcancel="onTouchEnd"
        @transitionend="onTransitionEnd"
      >
        <div v-if="!centered" class="mx-auto mt-2 h-1 w-10 shrink-0 rounded-full bg-zinc-300" />
        <div class="flex h-12 shrink-0 items-center px-4">
          <h2 class="text-lg font-semibold">{{ t('todo.new') }}</h2>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4">
          <p class="mb-1.5 text-sm text-zinc-500">{{ t('todo.which') }}</p>
          <div class="chips">
            <button v-for="r in start?.roots ?? []" :key="r.tag" class="chip" :class="{ on: root === r.tag }" @click="pickRoot(r.tag)">
              <span v-if="r.emoji" class="emoji">{{ r.emoji }}</span>{{ r.tag }}
            </button>
          </div>
          <template v-if="root !== null">
            <p class="mt-5 mb-1.5 text-sm text-zinc-500">{{ t('todo.what') }}</p>
            <div v-for="g in groups" :key="g.name" class="mt-3">
              <h4 class="gtitle" :style="{ borderLeftColor: g.color }">{{ g.name }}</h4>
              <div class="chips">
                <button v-for="x in g.tags" :key="x.label" class="chip" :class="{ on: chosen.has(x.label) }" @click="toggle(x.label)">
                  <span v-if="x.emoji" class="emoji">{{ x.emoji }}</span>{{ x.label }}
                </button>
              </div>
            </div>
            <div v-if="list?.ungrouped.length" class="mt-3">
              <h4 class="gtitle" style="border-left-color: var(--color-gray-400)">{{ t('tags.ungrouped') }}</h4>
              <div class="chips">
                <button v-for="tag in list.ungrouped" :key="tag" class="chip" :class="{ on: chosen.has(tag) }" @click="toggle(tag)">{{ tag }}</button>
              </div>
            </div>
          </template>
        </div>
        <footer class="shrink-0 border-t border-zinc-200 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <p v-if="create.error.value" class="mb-2 text-center text-sm text-red-600">{{ create.error.value.message }}</p>
          <div class="flex gap-3">
            <button class="h-12 flex-1 rounded-xl bg-zinc-100 font-semibold" @click="requestClose">{{ t('common.cancel') }}</button>
            <button
              class="h-12 flex-1 rounded-xl bg-indigo-600 font-semibold text-white disabled:opacity-40"
              :disabled="root === null || create.isPending.value || leaving"
              @click="create.mutate()"
            >
              {{ t('builder.create') }}
            </button>
          </div>
        </footer>
      </section>
    </div>
  </Teleport>
</template>

<style scoped>
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.chip {
  position: relative;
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
</style>
