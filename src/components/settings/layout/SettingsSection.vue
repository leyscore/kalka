<script setup lang="ts">
import { useId } from 'vue'

import { settingsSection } from '@/theme/settings/layout'

/**
 * A titled part of a Settings page, announced under that title. On a wide page the words stand on
 * the left and the choices on the right; a narrow one stacks them.
 */
const { heading, description } = defineProps<{ heading: string; description?: string }>()
defineSlots<{
  default(): unknown
  /** Words that take more than plain text. */
  description?(): unknown
  /** Buttons across from the heading. */
  actions?(): unknown
}>()
const titleId = useId()
const ui = settingsSection()
</script>

<template>
  <section :class="ui.root()" :aria-labelledby="titleId">
    <div :class="ui.header()">
      <div :class="ui.words()">
        <h3 :id="titleId" :class="ui.title()">{{ heading }}</h3>
        <p v-if="description || $slots.description" :class="ui.description()">
          <slot name="description">{{ description }}</slot>
        </p>
      </div>
      <div v-if="$slots.actions" :class="ui.actions()"><slot name="actions" /></div>
    </div>
    <div :class="ui.body()"><slot /></div>
  </section>
</template>
