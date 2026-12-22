<script setup lang="ts">
import type { SdkComponent, SdkFamily } from '#docs/sdk/component-meta'

import { SdkEventsTable, SdkExposedTable, SdkPropsTable, SdkSlotsTable } from './tables.ts'

defineProps<{ families: SdkFamily[] }>()

/** The tables that have something to show. */
const tablesOf = ({ props, events, slots, exposed }: SdkComponent) =>
  [
    { title: 'Props', table: SdkPropsTable, rows: props },
    { title: 'Events', table: SdkEventsTable, rows: events },
    { title: 'Slots', table: SdkSlotsTable, rows: slots },
    { title: 'Exposed', table: SdkExposedTable, rows: exposed }
  ].filter(({ rows }) => rows.length > 0)
</script>

<template>
  <section v-for="family in families" :key="family.name">
    <h2 :id="family.name.toLowerCase()">{{ family.name }}</h2>
    <template v-for="component in family.components" :key="component.name">
      <h3 :id="component.name.toLowerCase()">{{ component.name }}</h3>
      <p class="text-sm text-(--vp-c-text-2)">
        <code>{{ component.source }}</code>
      </p>
      <template v-for="{ title, table, rows } in tablesOf(component)" :key="title">
        <h4>{{ title }}</h4>
        <component :is="table" :rows="rows" />
      </template>
    </template>
  </section>
</template>
