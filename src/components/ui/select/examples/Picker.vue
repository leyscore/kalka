<script setup lang="ts">
import { ref, type Component } from 'vue'
import IconCircle from '~icons/hugeicons/circle'
import IconComponent from '~icons/hugeicons/component'
import IconDiamond from '~icons/hugeicons/diamond'
import IconHeart from '~icons/hugeicons/heart'
import IconHexagon from '~icons/hugeicons/hexagon'
import IconPlus from '~icons/hugeicons/plus'
import IconShapes from '~icons/hugeicons/shapes'
import IconSquare from '~icons/hugeicons/square'
import IconStar from '~icons/hugeicons/star'
import IconTriangle from '~icons/hugeicons/triangle'

import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppPicker, { type AppPickerItem } from '@/components/ui/select/AppPicker.vue'

/** Three pickers as the properties panel uses them: comfortable rows, compact rows, a grid. */
const components: AppPickerItem[] = [
  { value: 'card', label: 'Card', description: 'This file', group: 'Used here' },
  { value: 'card-compact', label: 'Card / Compact', description: 'This file', group: 'Used here' },
  { value: 'badge', label: 'Badge', description: 'This file', group: 'Everything' },
  { value: 'button', label: 'Button', description: 'Marketing kit', group: 'Everything' },
  { value: 'avatar', label: 'Avatar', description: 'Marketing kit', group: 'Everything' }
]

const variables: AppPickerItem[] = [
  { value: 'spacing/4', label: 'Spacing/4', group: 'Spacing' },
  { value: 'spacing/8', label: 'Spacing/8', group: 'Spacing' },
  { value: 'spacing/16', label: 'Spacing/16', group: 'Spacing' },
  { value: 'radius/8', label: 'Radius/8', group: 'Radius', disabled: true }
]

/** Two of each shape, filled then outlined: twelve, so a row down from the first is the ninth. */
const SHAPES: [name: string, icon: Component][] = [
  ['Circle', IconCircle],
  ['Square', IconSquare],
  ['Triangle', IconTriangle],
  ['Hexagon', IconHexagon],
  ['Star', IconStar],
  ['Heart', IconHeart]
]
const shapeIcons = new Map<string, Component>()
const shapes: AppPickerItem[] = []
for (const [name, icon] of SHAPES) {
  for (const [suffix, label] of [
    ['', name],
    ['-outline', `${name} outline`]
  ]) {
    const value = `${name.toLowerCase()}${suffix}`
    shapeIcons.set(value, icon)
    shapes.push({ value, label, description: 'Shapes' })
  }
}

/** What sets each picker apart; the template adds its icons and its footer. */
const pickers = [
  {
    name: 'Components',
    icon: IconPlus,
    props: {
      heading: 'Add instances',
      items: components,
      searchPlaceholder: 'Search components',
      emptyLabel: 'No components found'
    }
  },
  {
    name: 'Variables',
    icon: IconDiamond,
    props: {
      heading: 'Apply variable',
      items: variables,
      density: 'compact',
      searchPlaceholder: 'Search variables',
      emptyLabel: 'No variables found'
    }
  },
  {
    name: 'Shapes',
    icon: IconShapes,
    props: {
      heading: 'Insert shape',
      items: shapes,
      layout: 'grid',
      searchPlaceholder: 'Search shapes',
      emptyLabel: 'No shapes found'
    }
  }
] as const

const chosen = ref<string>()
const previewing = ref<string | null>(null)
</script>

<template>
  <div
    class="flex w-[240px] flex-col gap-2 rounded-lg border border-border bg-panel p-3 text-xs text-surface"
  >
    <div
      v-for="{ name, icon, props } in pickers"
      :key="name"
      class="flex items-center justify-between"
    >
      {{ name }}
      <AppPicker
        v-bind="props"
        close-label="Close"
        @select="chosen = $event"
        @highlight="name === 'Variables' && (previewing = $event)"
      >
        <template #trigger>
          <IconButton :label="props.heading"><component :is="icon" class="size-3.5" /></IconButton>
        </template>
        <template #leading="{ item }">
          <IconDiamond v-if="name === 'Variables'" class="size-3.5 text-component" />
          <component
            :is="shapeIcons.get(item.value)"
            v-else-if="name === 'Shapes'"
            class="size-4"
          />
          <IconComponent v-else class="size-3.5" />
        </template>
        <template v-if="name !== 'Components'" #footer="{ close, highlighted }">
          <p v-if="name === 'Shapes'" class="h-5 truncate px-1 text-[11px]">
            {{ highlighted?.label }}
          </p>
          <AppButton v-else class="w-full justify-start" @click="close()">
            <template #leading><IconPlus /></template>
            Create number variable
          </AppButton>
        </template>
      </AppPicker>
    </div>
    <p class="text-[11px] text-muted">Chosen: {{ chosen ?? 'none' }}</p>
    <p class="text-[11px] text-muted">Previewing: {{ previewing ?? 'none' }}</p>
  </div>
</template>
