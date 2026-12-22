<script setup lang="ts">
import { useId } from 'vue'

import { settingsSection } from '@/theme/settings/layout'

/**
 * A titled part of a Settings page, announced under that title. On a wide page the words stand on
 * the left and the choices on the right; a narrow one stacks them.
 */
const titleId = useId()
const ui = settingsSection()
</script>

<template>
  <section :class="ui.root()" :aria-labelledby="titleId">
    <div :class="ui.header()">
      <div :class="ui.words()">
        <h3 :id="titleId" :class="ui.title()"><slot name="title" /></h3>
        <p v-if="$slots.description" :class="ui.description()"><slot name="description" /></p>
      </div>
      <div v-if="$slots.actions" :class="ui.actions()"><slot name="actions" /></div>
    </div>
    <div :class="ui.body()"><slot /></div>
  </section>
</template>
