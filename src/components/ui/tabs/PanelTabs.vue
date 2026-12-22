<script setup lang="ts" generic="Value extends string">
import { panelTabs } from '@/theme/panel/page'

/** The tabs under a left panel's title, each a view of the same list. */
const { label, tabs } = defineProps<{
  label: string
  tabs: readonly { value: Value; label: string; count?: number }[]
}>()
const open = defineModel<Value>({ required: true })

const styles = panelTabs()
</script>

<template>
  <div role="tablist" :aria-label="label" :class="styles.list()">
    <button
      v-for="tab in tabs"
      :key="tab.value"
      type="button"
      role="tab"
      :aria-selected="open === tab.value"
      :data-value="tab.value"
      :class="styles.tab()"
      @click="open = tab.value"
    >
      {{ tab.label }}<span v-if="tab.count" :class="styles.count()">{{ tab.count }}</span>
    </button>
  </div>
</template>
