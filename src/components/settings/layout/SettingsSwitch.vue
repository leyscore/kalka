<script setup lang="ts">
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'
import { settingsLine } from '@/theme/settings/layout'

/** A setting that is on or off. The whole line is its label, so pressing the words flips it. */
defineOptions({ inheritAttrs: false })
const { label, description } = defineProps<{ label: string; description?: string }>()
const on = defineModel<boolean>({ required: true })
const line = settingsLine({ kind: 'switch' })
</script>

<template>
  <label :class="line.root()">
    <span>
      <span :class="line.title()">{{ label }}</span>
      <span v-if="description" :class="line.description()">{{ description }}</span>
    </span>
    <AppSwitch v-bind="$attrs" v-model="on" :label="label" />
  </label>
</template>
