<script setup lang="ts">
import { watchImmediate } from '@vueuse/core'
import { computed, shallowReactive, shallowRef } from 'vue'

import { EDITOR_TOOLS, type EditorToolDef, type Tool } from '@kalka/core/editor'

import { useEditor } from '#vue/editor/context'
import { provideToolbar, type ToolbarActions } from '#vue/primitives/Toolbar/context'

const { tools = EDITOR_TOOLS } = defineProps<{ tools?: EditorToolDef[] }>()

const editor = useEditor()
const activeTool = computed(() => editor.state.activeTool)
const expandedFlyout = shallowRef<Tool | null>(null)
const flyoutSelections = shallowReactive(new Map<Tool, Tool>())

// However a flyout's tool was chosen, by a shortcut included, its button shows it from then on.
watchImmediate(activeTool, (active) => {
  for (const { key, flyout } of tools) {
    if (flyout?.includes(active)) flyoutSelections.set(key, active)
  }
})

const actions: ToolbarActions = {
  setTool(tool) {
    editor.setTool(tool)
    expandedFlyout.value = null
  },
  toggleFlyout(tool) {
    expandedFlyout.value = tool === expandedFlyout.value ? null : tool
  },
  closeFlyout() {
    expandedFlyout.value = null
  }
}

provideToolbar({ editor, tools, activeTool, flyoutSelections, expandedFlyout, ...actions })
</script>

<template>
  <slot v-bind="{ tools, activeTool, flyoutSelections, expandedFlyout, actions }" />
</template>
