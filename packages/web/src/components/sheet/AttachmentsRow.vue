<script setup lang="ts">
import { Plus } from 'lucide-vue-next'
import { inject, ref } from 'vue'
import { t } from '../../i18n/index.ts'
import AttachmentField from '../AttachmentField.vue'
import { SHEET } from './context.ts'
import type { SheetPlugin } from './plugins.ts'
import SheetRow from './SheetRow.vue'

/**
 * The attachments are a heading whose tap goes straight to the file picker, with every attachment laid out below it at
 * full size, each removed by its own cross.
 */
defineProps<{ plugin: SheetPlugin }>()
const { attachments, uploading } = inject(SHEET)!
const field = ref<InstanceType<typeof AttachmentField> | null>(null)
</script>

<template>
  <div class="plug">
    <SheetRow :icon="plugin.icon" :name="plugin.name" tappable :aria-label="t('attach.add')" @click="field?.add()">
      <span class="v" />
      <Plus :size="18" class="chev add" />
    </SheetRow>
    <AttachmentField ref="field" v-model="attachments" v-model:busy="uploading" :class="{ 'pb-3': attachments.length || uploading }" />
  </div>
</template>
