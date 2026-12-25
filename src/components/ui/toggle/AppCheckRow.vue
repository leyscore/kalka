<script setup lang="ts">
import { useId } from 'vue'

import { checkRow } from '@/theme/toggle/checkbox'

import AppCheckbox from './AppCheckbox.vue'

/** A setting that is on or off: a checkbox named by the words beside it. */
const { label } = defineProps<{ label: string }>()
const checked = defineModel<boolean>({ required: true })
const labelId = useId()
</script>

<template>
  <label :class="checkRow">
    <AppCheckbox v-model="checked" :ariaLabelledby="labelId" />
    <span :id="labelId">{{ label }}</span>
  </label>
</template>
