<script setup lang="ts">
import { tv } from 'tailwind-variants'

import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'
import { slotClasses } from '@/components/ui/styles'
import { pageRow } from '@/theme/layers/pages'
import tabBarTheme from '@/theme/tab-bar'

const page = slotClasses(pageRow())
const tabBar = tv(tabBarTheme)

interface PageState {
  name: string
  active?: boolean
  dragging?: boolean
  dropPosition?: 'before' | 'after'
}

const PAGE_STATES: PageState[] = [
  { name: 'Normal' },
  { name: 'Active', active: true },
  { name: 'Dragging', dragging: true },
  { name: 'Drop before', dropPosition: 'before' },
  { name: 'Drop after', dropPosition: 'after' }
]
const tabs = [true, false].map((active) => ({
  name: active ? 'Active' : 'Inactive',
  active,
  classes: slotClasses(tabBar({ active }))
}))

const bar = slotClasses(tabBar())
const card = 'rounded-lg border border-border p-3 shadow-lg'
const title = 'mb-3 text-[11px] font-semibold tracking-wider text-muted uppercase'
</script>

<template>
  <div class="grid max-w-3xl grid-cols-2 gap-6">
    <section :class="[card, 'bg-panel']">
      <h2 :class="title">Page and panel states</h2>
      <SegmentedControl
        model-value="file"
        :options="[
          { value: 'file', label: 'File' },
          { value: 'assets', label: 'Assets' }
        ]"
        label="Panel"
        :ui="{ root: 'w-full' }"
      />
      <div class="mt-3 space-y-1">
        <div
          v-for="{ name, active, dragging, dropPosition } in PAGE_STATES"
          :key="name"
          :aria-label="name"
          :class="page.root"
          :data-active="active"
          :data-dragging="dragging"
          :data-drop-position="dropPosition"
        >
          <div v-if="dropPosition" :data-side="dropPosition" :class="page.drop" />
          <button :aria-current="active ? 'page' : undefined" :class="page.button">
            <span :class="page.name">{{ name }}</span>
          </button>
        </div>
        <div aria-label="Rename" :class="page.renaming">
          <input :class="page.field" value="Rename page" aria-label="Page name" />
        </div>
      </div>
    </section>

    <section :class="[card, 'bg-canvas']">
      <h2 :class="title">Tab states</h2>
      <div :class="bar.root">
        <div :class="bar.list">
          <button
            v-for="{ name, active, classes } in tabs"
            :key="name"
            :aria-label="`${name} tab`"
            :class="classes.trigger"
            :data-active="active || undefined"
          >
            <icon-hugeicons-file-01 :class="classes.icon" />
            <span :class="classes.label">{{ name }}</span>
            <span :class="classes.close" :data-active="active || undefined">
              <icon-hugeicons-x :class="classes.closeIcon" />
            </span>
          </button>
        </div>
        <button aria-label="New design" :class="bar.newTab">
          <icon-hugeicons-plus :class="bar.newIcon" />
        </button>
      </div>
    </section>
  </div>
</template>
