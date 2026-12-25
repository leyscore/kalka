<script setup lang="ts">
import { useId } from 'vue'

import { launchPartTheme } from '@/theme/launch'

/** A field of the dialog under its name. */
const { label } = defineProps<{ label: string }>()
const ui = launchPartTheme()
const id = useId()
</script>

<template>
  <div :class="ui.field()">
    <label :for="id" :class="ui.label()">{{ label }}</label>
    <slot :id="id" />
  </div>
</template>
