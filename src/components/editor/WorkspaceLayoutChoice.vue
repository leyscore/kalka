<script setup lang="ts" generic="Value extends string">
import {
  DropdownMenuItemIndicator,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem
} from 'reka-ui'

import { vTestId } from '@kalka/vue'

import { menuItem, useMenuUI } from '@/components/ui/menu/menu'

/** One part of the workspace in its layout menu, such as the toolbar, and where it can stand. */
const { name, options } = defineProps<{
  /** The part's name in the test ids of its options. */
  name: string
  heading: string
  options: { value: Value; label: string }[]
  disabled?: boolean
}>()
const model = defineModel<Value>({ required: true })

function choose(value: unknown) {
  const option = options.find((candidate) => candidate.value === value)
  if (option) model.value = option.value
}

const styles = useMenuUI()
const rowClass = menuItem({ justify: 'start', class: 'relative pl-7' })
</script>

<template>
  <DropdownMenuLabel :class="styles.label">{{ heading }}</DropdownMenuLabel>
  <DropdownMenuRadioGroup :model-value="model" @update:model-value="choose">
    <DropdownMenuRadioItem
      v-for="{ value, label } in options"
      :key="value"
      v-test-id="`workspace-layout-${name}-${value}`"
      :value="value"
      :disabled="disabled"
      :class="rowClass"
    >
      <DropdownMenuItemIndicator class="absolute left-2">
        <icon-hugeicons-check class="size-3.5" />
      </DropdownMenuItemIndicator>
      {{ label }}
    </DropdownMenuRadioItem>
  </DropdownMenuRadioGroup>
</template>
