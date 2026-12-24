<script setup lang="ts" generic="T extends string | number">
import {
  SelectGroup,
  SelectItem,
  SelectItemText,
  SelectLabel,
  SelectRoot,
  SelectSeparator,
  SelectTrigger
} from 'reka-ui'
import { tv } from 'tailwind-variants'

import { useRetainedPopup } from '@kalka/vue'

import { useSlotClasses, type ThemeUI } from '@/components/ui/styles'
import theme, { type AppGroupedSelectTheme } from '@/theme/select/grouped'

import SelectList from './SelectList.vue'

interface Choice<Value> {
  value: Value
  label: string
}

/** A select whose options come in labelled groups with a rule between them. */
defineOptions({ inheritAttrs: false })
const { displayValue, groups, ui } = defineProps<{
  groups: { label?: string; items: Choice<T>[] }[]
  /** The trigger's text; the owner words it, for instance a value with its unit. */
  displayValue: string
  ui?: ThemeUI<AppGroupedSelectTheme>
}>()
const value = defineModel<T>({ required: true })
const classes = useSlotClasses(tv(theme), () => ui)
const { open, portalActive } = useRetainedPopup()
</script>

<template>
  <SelectRoot v-model="value" v-model:open="open">
    <SelectTrigger v-bind="$attrs" :class="classes.trigger">
      <slot name="value">{{ displayValue }}</slot>
      <icon-hugeicons-chevron-down class="size-2.5 shrink-0 text-muted" />
    </SelectTrigger>
    <SelectList :active="portalActive" :classes="classes" :gap="4">
      <template v-for="(group, index) in groups" :key="index">
        <SelectSeparator v-if="index > 0" :class="classes.separator" />
        <SelectGroup>
          <SelectLabel v-if="group.label" :class="classes.label">{{ group.label }}</SelectLabel>
          <SelectItem
            v-for="choice in group.items"
            :key="String(choice.value)"
            :value="choice.value"
            :class="classes.item"
          >
            <SelectItemText>{{ choice.label }}</SelectItemText>
          </SelectItem>
        </SelectGroup>
      </template>
    </SelectList>
  </SelectRoot>
</template>
