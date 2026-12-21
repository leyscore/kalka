<script setup lang="ts">
import { computed } from 'vue'

import { useDialogUI, type DialogUI } from './ui'

/** The dialog's scrolling middle. */
const { ui } = defineProps<{ ui?: DialogUI }>()
const classes = computed(() => useDialogUI(ui))
</script>

<template>
  <div data-slot="dialog-body" :class="classes.body"><slot /></div>
</template>
