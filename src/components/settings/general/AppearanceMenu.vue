<script setup lang="ts" generic="Value extends string">
import AppSelect from '@/components/ui/select/AppSelect.vue'
import { settingsLine } from '@/theme/settings/layout'

/** A preference picked from a menu; pressing its name reaches the menu too. */
defineOptions({ inheritAttrs: false })
const { label, options } = defineProps<{
  label: string
  options: { value: Value; label: string }[]
}>()
const value = defineModel<Value>({ required: true })
const line = settingsLine({ kind: 'switch' })
</script>

<template>
  <label :class="line.root()">
    <span :class="line.title()">{{ label }}</span>
    <AppSelect
      v-bind="$attrs"
      v-model="value"
      :label="label"
      :options="options"
      :ui="{ trigger: 'w-full sm:w-auto sm:max-w-64' }"
    />
  </label>
</template>
