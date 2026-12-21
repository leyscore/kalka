<script setup lang="ts">
import { computed } from 'vue'

import { useDialogUI, type DialogUI } from './ui'

/** The dialog's button row, actions at the trailing edge with the main one last. */
const props = defineProps<{ ui?: DialogUI }>()
const classes = computed(() => useDialogUI(props.ui))
</script>

<template>
  <footer data-slot="dialog-footer" :class="classes.footer"><slot /></footer>
</template>
