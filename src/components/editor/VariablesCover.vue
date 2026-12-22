<script setup lang="ts">
import { defineAsyncComponent } from 'vue'

import { useEditorStore } from '@/app/editor/active-store'
import { latch } from '@/app/shell/latch'

/** Variables as a page over the panels and the canvas, whose code loads the first time it opens. */
const VariablesPage = defineAsyncComponent(() => import('@/components/variables/VariablesPage.vue'))
const store = useEditorStore()
const used = latch(() => store.state.variablesOpen)
</script>

<template>
  <VariablesPage
    v-if="used"
    v-show="store.state.variablesOpen"
    :open="store.state.variablesOpen"
    class="absolute inset-0"
  />
</template>
