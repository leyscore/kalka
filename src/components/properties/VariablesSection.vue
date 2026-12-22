<script setup lang="ts">
import { computed } from 'vue'

import { useI18n, useSceneComputed } from '@kalka/vue'

import { useEditorStore } from '@/app/editor/active-store'
import IconButton from '@/components/ui/button/IconButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

/** How many variables the document has, and the way to their dialog. */
const emit = defineEmits<{ openDialog: [] }>()
const { panels, variables: messages } = useI18n()
const store = useEditorStore()

const variableTotal = useSceneComputed(() => store.getVariableCount())
const collectionTotal = useSceneComputed(() => store.getCollectionCount())
const lines = computed(() => [
  { label: panels.value.variables, total: variableTotal.value },
  { label: messages.value.collections, total: collectionTotal.value }
])
const empty = computed(() => variableTotal.value === 0)
</script>

<template>
  <PanelSection :label="panels.variables" :empty>
    <template #actions>
      <IconButton :label="panels.openVariables" @click="emit('openDialog')">
        <icon-hugeicons-square-arrow-out-up-right class="size-3.5" />
      </IconButton>
    </template>
    <p v-if="empty" class="mt-1 text-[11px] text-muted">{{ panels.noLocalVariables }}</p>
    <dl v-else class="mt-1 grid grid-cols-[1fr_auto] gap-y-0.5 text-[11px] text-muted">
      <template v-for="{ label, total } in lines" :key="label">
        <dt>{{ label }}</dt>
        <dd class="tabular-nums">{{ total }}</dd>
      </template>
    </dl>
  </PanelSection>
</template>
