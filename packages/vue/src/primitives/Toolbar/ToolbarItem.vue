<script setup lang="ts">
import type { Tool } from '@kalka/core/editor'

import { useToolbar } from '#vue/primitives/Toolbar/context'

const { tool } = defineProps<{ tool: Tool }>()

const { activeTool, setTool } = useToolbar()
const actions = { select: () => setTool(tool) }
</script>

<template>
  <slot :tool="tool" :active="tool === activeTool" :actions="actions" />
</template>
