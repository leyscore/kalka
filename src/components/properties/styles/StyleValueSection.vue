<script setup lang="ts">
import IconButton from '@/components/ui/button/IconButton.vue'

/** What a style is made of, such as its paints or effects, under a heading with an add button. */
defineOptions({ inheritAttrs: false })
const { label, addLabel } = defineProps<{ label: string; addLabel: string }>()
const emit = defineEmits<{ add: [] }>()
</script>

<template>
  <div>
    <div class="mb-1 flex h-6 items-center justify-between">
      <span class="text-[11px] font-medium text-surface">{{ label }}</span>
      <IconButton v-bind="$attrs" :label="addLabel" @click="emit('add')">
        <icon-hugeicons-plus class="size-3.5" />
      </IconButton>
    </div>
    <slot />
  </div>
</template>
