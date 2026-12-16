<script setup lang="ts">
import { useMutation, useQuery, useQueryClient } from '@tanstack/vue-query'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { api } from '../api.ts'
import { refetchAfterEventWrite } from '../eventWrites.ts'
import { t } from '../i18n/index.ts'
import { configQuery } from '../queries.ts'
import { useSheetDrag } from '../sheetDrag.ts'
import type { Discarded } from '../undo.ts'
import { isDesktop } from '../viewport.ts'
import UnitFields from './sheet/UnitFields.vue'
import { readUnit, unitForm, type UnitForm } from './sheet/unitForm.ts'

/**
 * One unit: its name, decimals and step, saved together. The tags in it are each tag's own business, so they join and
 * leave where the tags are. `name` is empty for a unit still to be made; `draft` is what the sheet reopens with after
 * its discard was undone.
 */
const props = defineProps<{ name: string; draft?: UnitForm }>()
/** `close` carries what was thrown away when it closed with changes it never saved. */
const emit = defineEmits<{ close: [discarded?: Discarded<UnitForm>] }>()

const { data: config } = useQuery(configQuery)
const kept = computed(() => (props.name === '' ? undefined : config.value?.units[props.name]))
const initial = computed(() => unitForm(kept.value ? { name: props.name, ...kept.value } : undefined))
const form = ref<UnitForm>(props.draft ?? initial.value)
/** Whether the form holds the unit yet; it may not have loaded when the sheet opens. */
const loaded = ref(props.draft !== undefined || props.name === '' || kept.value !== undefined)
watch(kept, (unit) => {
  if (loaded.value || !unit) return
  form.value = initial.value
  loaded.value = true
})
const unit = computed(() => readUnit(form.value))
const dirty = computed(() => loaded.value && JSON.stringify(form.value) !== JSON.stringify(initial.value))

const queryClient = useQueryClient()

const save = useMutation({
  mutationFn: async () => {
    const next = unit.value!
    const json = { name: next.name, unit: { decimals: next.decimals, step: next.step } }
    const res = props.name === '' ? await api.units.$post({ json }) : await api.units[':name'].$put({ param: { name: props.name }, json })
    if (res.status === 409) throw new Error(t('units.exists', { name: next.name }))
    if (!res.ok) throw new Error(t('units.saveFailed', { status: res.status }))
    return next.name
  },
  onSuccess: async (name) => {
    await Promise.all(['config', 'cardInputs', 'rules'].map((key) => queryClient.invalidateQueries({ queryKey: [key] })))
    // A new name reaches the records already kept in the unit.
    if (name !== props.name) refetchAfterEventWrite(queryClient)
    leave()
  },
})

// ---------- the sheet ----------
const centered = isDesktop.value

/** What closing threw away, handed to whoever opened the sheet so it can offer it back. */
let discarded: Discarded<UnitForm> | undefined

const { sheet, sheetStyle, backdrop, animated, leaving, leave, isLeaveEnd, onTouchStart, onTouchMove, onTouchEnd } = useSheetDrag({
  onRequestClose: requestClose,
  centered,
  onLeft: () => emit('close', discarded),
})

/** Closing never asks: a name, decimals or step not yet saved go along, to be taken back. */
function requestClose() {
  if (leaving.value) return
  if (dirty.value) discarded = { message: t('undo.unit', { unit: props.name || form.value.name.trim() || t('units.newTitle') }), draft: { ...form.value } }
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
        <div class="flex min-h-11 shrink-0 items-center px-4 py-1">
          <h2 class="text-lg font-semibold">{{ name || t('units.newTitle') }}</h2>
        </div>
        <div class="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-zinc-50 pb-6">
          <div class="bg-white px-4 pt-2 pb-4">
            <UnitFields v-model="form" :focus="name === ''" />
          </div>
        </div>
        <footer class="shrink-0 border-t border-zinc-200 px-4 pt-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          <p v-if="save.error.value" class="mb-2 text-center text-sm text-red-600">{{ save.error.value.message }}</p>
          <div class="grid grid-cols-2 gap-3">
            <button class="h-12 rounded-xl bg-zinc-100 font-semibold" @click="requestClose">{{ t('common.cancel') }}</button>
            <button
              class="h-12 rounded-xl bg-indigo-600 font-semibold text-white disabled:opacity-40"
              :disabled="!unit || (name !== '' && !dirty) || save.isPending.value || leaving"
              @click="save.mutate()"
            >
              {{ t(name === '' ? 'units.create' : 'rules.save') }}
            </button>
          </div>
        </footer>
      </section>
    </div>
  </Teleport>
</template>
