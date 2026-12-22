<script setup lang="ts" generic="T extends string">
import { SelectItem, SelectItemIndicator, SelectItemText, SelectRoot } from 'reka-ui'
import { tv } from 'tailwind-variants'

import { useRetainedPopup } from '@kalka/vue'

import SelectList from '@/components/ui/select/SelectList.vue'
import { useSlotClasses } from '@/components/ui/styles'
import theme from '@/theme/panel/field-menu'

/**
 * A menu opened from inside a property's field by a `FieldMenuTrigger` in the default slot. The
 * field stays inside the menu, so what it shows may change with the choice and still get focus
 * back when the menu closes.
 */
const {
  current,
  disabled = false,
  options
} = defineProps<{
  options: readonly { value: T; label: string }[]
  /** The choice in force, with a check mark; left out when every row is an action. */
  current?: T
  /** Leaves the field without its menu, such as a gap that cannot be automatic. */
  disabled?: boolean
}>()
const emit = defineEmits<{ choose: [value: T] }>()

const { open, portalActive } = useRetainedPopup()
const menu = tv(theme)
const classes = useSlotClasses(
  () => menu({ checks: current !== undefined }),
  () => undefined
)

function choose(value: unknown) {
  const option = options.find((candidate) => candidate.value === value)
  if (option) emit('choose', option.value)
}
</script>

<template>
  <!-- An empty value matches no row, so choosing the same action twice still counts. -->
  <SelectRoot v-model:open="open" :model-value="current ?? ''" @update:model-value="choose">
    <slot />
    <SelectList :active="portalActive && !disabled" :classes="classes" :gap="4">
      <SelectItem v-for="{ label, value } in options" :key="value" :class="classes.item" :value>
        <SelectItemIndicator :class="classes.indicator">
          <icon-hugeicons-check class="size-3 text-primary" />
        </SelectItemIndicator>
        <SelectItemText>{{ label }}</SelectItemText>
      </SelectItem>
    </SelectList>
  </SelectRoot>
</template>
