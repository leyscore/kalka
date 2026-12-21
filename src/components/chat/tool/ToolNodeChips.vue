<script setup lang="ts">
import { useAIMessages } from '@kalka/vue'

import { useToolNodes } from '@/components/chat/tool/useToolNodes'
import { slotClasses } from '@/components/ui/styles'
import { chatToolTheme } from '@/theme/chat/tool'

/** The layers a tool call touched, each leading to its place on the canvas. */
const { ids } = defineProps<{ ids: readonly string[] }>()
const t = useAIMessages()
const classes = slotClasses(chatToolTheme())
const { nodes: layers, show } = useToolNodes(() => ids)
</script>

<template>
  <div v-if="layers.length > 0" data-slot="chat-tool-nodes" :class="classes.nodes">
    <button
      v-for="{ id, label, present } in layers"
      :key="id"
      type="button"
      :class="classes.node"
      :aria-label="t.showNodeOnCanvas({ name: label })"
      :disabled="!present"
      @click="show(id)"
    >
      <icon-hugeicons-crosshair :class="classes.nodeIcon" aria-hidden="true" />
      <span :class="classes.nodeLabel">{{ label }}</span>
    </button>
  </div>
</template>
