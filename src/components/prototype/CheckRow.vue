<script setup lang="ts">
import { useId } from 'vue'

import AppCheckbox from '@/components/ui/toggle/AppCheckbox.vue'
import { prototypePanel } from '@/theme/prototype/panel'

/** A setting that is on or off: a checkbox named by the words beside it. */
const { label } = defineProps<{ label: string }>()
const checked = defineModel<boolean>({ required: true })
const labelId = useId()
const { check } = prototypePanel()
</script>

<template>
  <label :class="check()">
    <AppCheckbox v-model="checked" :ariaLabelledby="labelId" />
    <span :id="labelId">{{ label }}</span>
  </label>
</template>
