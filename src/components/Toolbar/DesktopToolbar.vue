<script setup lang="ts">
import { ToolbarButton, ToolbarRoot } from 'reka-ui'
import { computed, useTemplateRef } from 'vue'

import type { EditorToolDef } from '@kalka/core/editor'
import { getToolbarToolSelection, useEditorMessages, useToolbar } from '@kalka/vue'

import { setToolbarEdge, TOOLBAR_EDGES, toolbarEdge as edge } from '@/app/shell/workspace/layout'
import { useEdgeDrag } from '@/components/Toolbar/drag'
import { provideToolbarPopoverSide, TOOLBAR_POPOVER_SIDE } from '@/components/Toolbar/edge'
import ToolbarTool from '@/components/Toolbar/ToolbarTool.vue'
import { useToolNames } from '@/components/Toolbar/tools'
import { useGlide } from '@/components/ui/motion/useGlide'
import Tip from '@/components/ui/overlay/Tip.vue'
import { glidePills } from '@/theme/motion/glide'
import { toolbarDock } from '@/theme/toolbar-dock'

/**
 * The toolbar over the canvas, on the edge it was dragged to by its grip; on the left and right
 * it stands vertical. The slot holds the commands and modes after the tools.
 */
const { toolsIdle = false } = defineProps<{
  tools: EditorToolDef[]
  /**
   * A mode after the tools, such as comments, is on: no tool shows pressed, so the accent pill
   * moves to that mode's button instead of leaving its white icon on the bare toolbar.
   */
  toolsIdle?: boolean
}>()

const messages = useEditorMessages()
const nameOf = useToolNames()
const { activeTool, flyoutSelections } = useToolbar()
const styles = toolbarDock()

const orientation = computed(() =>
  edge.value === 'left' || edge.value === 'right' ? 'vertical' : 'horizontal'
)
const popoverSide = computed(() => TOOLBAR_POPOVER_SIDE[edge.value])
provideToolbarPopoverSide(popoverSide)

const { dragging, target, carried, gripListeners } = useEdgeDrag({
  dock: useTemplateRef<HTMLElement>('dock'),
  edge: () => edge.value,
  onDrop: setToolbarEdge
})

/** The tool a button gives and the key of its group. */
function tip(tool: EditorToolDef): string {
  const shown = getToolbarToolSelection(tool, activeTool.value, flyoutSelections)
  return `${nameOf.value(shown)} (${tool.shortcut})`
}

// The active tool's accent pill slides from tool to tool, and a soft one follows the pointer.
const bar = useTemplateRef<{ $el: HTMLElement }>('bar')
const barElement = computed(() => bar.value?.$el)
const items = 'button'
useGlide(barElement, {
  items,
  active: 'button[aria-pressed="true"]',
  pillClass: glidePills.accent
})
useGlide(barElement, { items, hover: true, pillClass: glidePills.hover })
</script>

<template>
  <div v-if="dragging" data-slot="toolbar-drop-zones" :class="styles.zones()">
    <div
      v-for="zone in TOOLBAR_EDGES"
      :key="zone"
      :data-edge="zone"
      :data-hot="zone === target || undefined"
      :class="styles.zone()"
    />
  </div>
  <div
    ref="dock"
    data-test-id="toolbar-dock"
    data-canvas-obstacle
    :data-edge="edge"
    :data-dragging="dragging || undefined"
    :class="styles.root()"
    :style="carried"
  >
    <ToolbarRoot ref="bar" data-test-id="toolbar" :orientation="orientation" :class="styles.bar()">
      <Tip :label="messages.moveToolbar" :side="popoverSide" :disabled="dragging">
        <ToolbarButton
          data-test-id="toolbar-grip"
          :aria-label="messages.moveToolbar"
          :class="styles.grip()"
          v-bind="gripListeners"
        >
          <icon-hugeicons-drag-drop-vertical :class="styles.gripIcon()" />
        </ToolbarButton>
      </Tip>
      <Tip v-for="tool in tools" :key="tool.key" :side="popoverSide" :label="tip(tool)">
        <ToolbarTool :tool="tool" :idle="toolsIdle" />
      </Tip>
      <!-- Inserting rather than drawing: commands such as placing an icon. -->
      <span aria-hidden="true" :class="styles.separator()" />
      <slot />
    </ToolbarRoot>
  </div>
</template>
