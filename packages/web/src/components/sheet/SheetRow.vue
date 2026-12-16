<script setup lang="ts">
import type { Component } from 'vue'

/** The line of one plugin: its icon and name when it keeps them, then whatever the plugin draws; with neither, the plugin fills the line. */
defineProps<{ icon?: Component; name?: string; tappable?: boolean }>()
</script>

<template>
  <component :is="tappable ? 'button' : 'div'" class="row">
    <span v-if="icon || name !== undefined" class="k" :class="{ bare: name === undefined }">
      <component :is="icon" v-if="icon" :size="18" class="ico" />
      <template v-if="name !== undefined">{{ name }}</template>
    </span>
    <slot />
  </component>
</template>
