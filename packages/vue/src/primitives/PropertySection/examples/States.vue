<script setup lang="ts">
import { ref, shallowRef } from 'vue'

import type { Color, Fill } from '@kalka/scene-graph'
import { colorToCSS } from '@kalka/scene-graph/color'

import {
  PropertyListAdd,
  PropertyListItem,
  PropertyListRemove,
  PropertyListRoot,
  PropertyListVisibility
} from '#vue/primitives/PropertyList'
import {
  PropertySectionActions,
  PropertySectionContent,
  PropertySectionEmptyAction,
  PropertySectionHeader,
  PropertySectionRoot,
  PropertySectionTitle
} from '#vue/primitives/PropertySection'
import { SegmentedControlItem, SegmentedControlRoot } from '#vue/primitives/SegmentedControl'

/** A panel for a poster's background: its shape, its paints and its shadow. */
const shape = shallowRef('Square')
const turns = shallowRef(0)
const shadow = shallowRef<string>()

const paint = (color: Omit<Color, 'a'>): Fill => ({
  type: 'SOLID',
  color: { ...color, a: 1 },
  opacity: 1,
  visible: true
})
const SKY = paint({ r: 0.36, g: 0.62, b: 0.98 })
const paints = ref([SKY, paint({ r: 0.98, g: 0.71, b: 0.35 })])

const line = 'border-[var(--vp-c-divider)]'
const chip = 'rounded-full bg-[var(--vp-c-bg-alt)] px-3 py-1'
</script>

<template>
  <div
    :class="[line, 'w-full max-w-sm divide-y rounded-xl border bg-[var(--vp-c-bg-soft)] text-sm']"
  >
    <PropertySectionRoot :class="[line, 'p-4']" default-open>
      <PropertySectionHeader class="mb-2 flex gap-2">
        <PropertySectionTitle class="grow text-left font-medium">
          Shape (click to fold)
        </PropertySectionTitle>
        <PropertySectionActions> Turned {{ turns * 90 }}° </PropertySectionActions>
      </PropertySectionHeader>
      <PropertySectionContent class="flex flex-wrap gap-4">
        <SegmentedControlRoot v-model="shape" aria-label="Shape" class="flex">
          <SegmentedControlItem
            v-for="name in ['Square', 'Wide', 'Tall']"
            :key="name"
            :value="name"
            :class="[chip, 'data-[state=on]:font-bold data-[state=on]:underline']"
          >
            {{ name }}
          </SegmentedControlItem>
        </SegmentedControlRoot>
        <!-- Buttons that act, rather than a choice that stays. -->
        <SegmentedControlRoot mode="action" aria-label="Turn" @action="turns += Number($event)">
          <SegmentedControlItem value="-1" :class="chip"> Turn left </SegmentedControlItem>
          <SegmentedControlItem value="1" :class="chip"> Turn right </SegmentedControlItem>
        </SegmentedControlRoot>
      </PropertySectionContent>
    </PropertySectionRoot>

    <PropertyListRoot
      v-slot="{ items }"
      prop-key="fills"
      :items="paints"
      @add="paints.unshift({ ...$event })"
      @remove="paints.splice($event, 1)"
      @toggle-visibility="paints[$event].visible = !paints[$event].visible"
    >
      <ul :class="[line, 'space-y-2 p-4']">
        <li v-for="(item, index) in items" :key="index">
          <PropertyListItem
            v-slot="{ hidden }"
            prop-key="fills"
            :index
            class="flex items-center gap-3 data-[hidden]:opacity-40"
          >
            <span class="size-5 rounded-full" :style="{ background: colorToCSS(item.color) }" />
            <span class="grow">Paint {{ items.length - index }}</span>
            <PropertyListVisibility prop-key="fills" :index :class="chip">
              {{ hidden ? 'Show' : 'Hide' }}
            </PropertyListVisibility>
            <PropertyListRemove prop-key="fills" :index :class="chip"> Delete </PropertyListRemove>
          </PropertyListItem>
        </li>
        <PropertyListAdd prop-key="fills" :item="SKY" :class="chip"> Paint over </PropertyListAdd>
      </ul>
    </PropertyListRoot>

    <!-- A section with nothing in it yet offers its first item. -->
    <PropertySectionRoot :class="[line, 'p-4']" :empty="!shadow">
      <PropertySectionHeader class="font-medium"> Shadow </PropertySectionHeader>
      <PropertySectionEmptyAction :class="chip" @activate="shadow = 'Soft'">
        Cast a shadow
      </PropertySectionEmptyAction>
      <PropertySectionContent>{{ shadow }}</PropertySectionContent>
    </PropertySectionRoot>
  </div>
</template>
