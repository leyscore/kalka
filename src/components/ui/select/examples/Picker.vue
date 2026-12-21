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

const chosen = ref<string>()
const previewing = ref<string | null>(null)
</script>

<template>
  <div
    class="flex w-[240px] flex-col gap-2 rounded-lg border border-border bg-panel p-3 text-xs text-surface"
  >
    <div class="flex items-center justify-between">
      Components
      <AppPicker
        heading="Add instances"
        :items="components"
        search-placeholder="Search components"
        empty-label="No components found"
        close-label="Close"
        @select="chosen = $event"
      >
        <template #trigger>
          <IconButton label="Add instances"><IconPlus class="size-3.5" /></IconButton>
        </template>
        <template #leading><IconComponent class="size-3.5" /></template>
      </AppPicker>
    </div>
    <div class="flex items-center justify-between">
      Variables
      <AppPicker
        heading="Apply variable"
        :items="variables"
        density="compact"
        search-placeholder="Search variables"
        empty-label="No variables found"
        close-label="Close"
        @select="chosen = $event"
        @highlight="previewing = $event"
      >
        <template #trigger>
          <IconButton label="Apply variable"><IconDiamond class="size-3.5" /></IconButton>
        </template>
        <template #leading><IconDiamond class="size-3.5 text-component" /></template>
        <template #footer="{ close }">
          <AppButton class="w-full justify-start" @click="close()">
            <template #leading><IconPlus /></template>
            Create number variable
          </AppButton>
        </template>
      </AppPicker>
    </div>
    <div class="flex items-center justify-between">
      Shapes
      <AppPicker
        heading="Insert shape"
        :items="shapes"
        layout="grid"
        search-placeholder="Search shapes"
        empty-label="No shapes found"
        close-label="Close"
        @select="chosen = $event"
      >
        <template #trigger>
          <IconButton label="Insert shape"><IconShapes class="size-3.5" /></IconButton>
        </template>
        <template #leading="{ item }">
          <component :is="shapeIcons.get(item.value)" class="size-4" />
        </template>
        <template #footer="{ highlighted }">
          <p class="h-5 truncate px-1 text-[11px]">{{ highlighted?.label }}</p>
        </template>
      </AppPicker>
    </div>
    <p class="text-[11px] text-muted">Chosen: {{ chosen ?? 'none' }}</p>
    <p class="text-[11px] text-muted">Previewing: {{ previewing ?? 'none' }}</p>
  </div>
</template>
