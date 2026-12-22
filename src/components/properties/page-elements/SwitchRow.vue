<script setup lang="ts">
import AppSwitch from '@/components/ui/toggle/AppSwitch.vue'

/** A setting that is on or off, with its name on the left. */
defineOptions({ inheritAttrs: false })
const { label, on } = defineProps<{ label: string; on: boolean }>()
const emit = defineEmits<{ change: [on: boolean] }>()
</script>

<template>
  <div class="flex items-center justify-between text-xs text-muted">
    <span>{{ label }}</span>
    <AppSwitch
      v-bind="$attrs"
      :label="label"
      :model-value="on"
      @update:model-value="(value) => emit('change', value)"
    />
  </div>
</template>
