<script setup lang="ts">
import type { SdkComponent } from '#docs/sdk/component-meta'

import { SdkEventsTable, SdkExposedTable, SdkPropsTable, SdkSlotsTable } from './tables.ts'

const { components } = defineProps<{ components: SdkComponent[] }>()

/** The tables that have something to show. */
const sectionsOf = ({ props, events, slots, exposed }: SdkComponent) =>
  [
    { title: 'Props', table: SdkPropsTable, rows: props },
    { title: 'Events', table: SdkEventsTable, rows: events },
    { title: 'Slots', table: SdkSlotsTable, rows: slots },
    { title: 'Exposed', table: SdkExposedTable, rows: exposed }
  ].filter(({ rows }) => rows.length > 0)
</script>

<template>
  <section v-for="component in components" :key="component.source" class="mt-8 first:mt-0">
    <h3 :id="component.name.toLowerCase()">{{ component.name }}</h3>
    <p class="text-sm text-(--vp-c-text-2)">
      Generated from <code>{{ component.source }}</code>
    </p>
    <template v-for="{ title, table, rows } in sectionsOf(component)" :key="title">
      <h4>{{ title }}</h4>
      <component :is="table" :rows="rows" />
    </template>
    <p v-if="sectionsOf(component).length === 0" class="text-sm text-(--vp-c-text-2)">
      No component-specific props, events, slots, or exposed members.
    </p>
  </section>
</template>
