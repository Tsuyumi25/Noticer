<script setup lang="ts">
import { useQuery } from '@tanstack/vue-query'
import { PURE_CARD } from 'server/pure'
import { computed, ref } from 'vue'
import { configQuery } from '../queries.ts'
import type { Discarded } from '../undo.ts'
import { asVersion, versionPick, type ConflictEvent } from '../versions.ts'
import CheckinSheet, { type CheckinDraft } from './CheckinSheet.vue'
import QuickNoteSheet, { type QuickNoteDraft } from './QuickNoteSheet.vue'

/** What an edit closed without saving held: the version it was on, and the sheet's own draft. */
export interface EditorDraft {
  version: number
  sheet: CheckinDraft | QuickNoteDraft
}

/** `draft`: what the editor reopens with after its discard was undone. */
const props = defineProps<{ event: ConflictEvent; draft?: EditorDraft; docked?: boolean }>()
/** `close` carries what was thrown away when it closed with changes it never saved. */
const emit = defineEmits<{ close: [discarded?: Discarded<EditorDraft>] }>()

const { data: config } = useQuery(configQuery)
const card = computed(() => config.value?.cards.find((c) => c.id === props.event.cardId))

const version = ref(props.draft?.version ?? 0)
const switched = ref(false)
function showVersion(index: number) {
  version.value = index
  switched.value = true
}

/** A draft goes back only to the version it came from; switching versions starts that one afresh. */
const draftFor = (index: number) => (props.draft?.version === index ? props.draft.sheet : undefined)
const close = (discarded?: Discarded<CheckinDraft | QuickNoteDraft>) =>
  emit('close', discarded && { message: discarded.message, draft: { version: version.value, sheet: discarded.draft } })

const sheet = ref<InstanceType<typeof CheckinSheet> | InstanceType<typeof QuickNoteSheet> | null>(null)
defineExpose({
  get dirty() {
    return sheet.value?.dirty ?? false
  },
  requestClose: () => sheet.value?.requestClose(),
})
</script>

<template>
  <QuickNoteSheet
    v-if="event.cardId === PURE_CARD"
    ref="sheet"
    :key="`${event.id}-${version}`"
    :event="asVersion(event, version)"
    :draft="draftFor(version)"
    :versions="versionPick(event, version)"
    :instant="switched"
    :docked="docked"
    @version="showVersion"
    @close="close"
  />
  <CheckinSheet
    v-else-if="card"
    ref="sheet"
    :key="`${event.id}-${version}`"
    :card="{ id: card.id, name: card.name, emoji: card.emoji }"
    :event="asVersion(event, version)"
    :draft="draftFor(version) as CheckinDraft | undefined"
    :versions="versionPick(event, version)"
    :instant="switched"
    :docked="docked"
    @version="showVersion"
    @close="close"
  />
</template>
