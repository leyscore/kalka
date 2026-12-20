<script setup lang="ts">
import { useEventListener } from '@vueuse/core'
import { ToolbarButton, ToolbarRoot } from 'reka-ui'
import { computed, ref, useTemplateRef } from 'vue'

import type { EditorToolDef } from '@kalka/core/editor'
import {
  getToolbarToolSelection,
  isToolbarToolActive,
  toolbarToolTestId,
  ToolbarItem
} from '@kalka/vue'
import type { Tool } from '@kalka/vue'

import { TOOLBAR_EDGES, type ToolbarEdge } from '@/app/shell/workspace/layout'
import {
  nearestEdge,
  provideToolbarPopoverSide,
  TOOLBAR_POPOVER_SIDE
} from '@/components/Toolbar/edge'
import ToolButton from '@/components/Toolbar/ToolButton.vue'
import ToolFlyout from '@/components/Toolbar/ToolFlyout.vue'
import type { ToolbarUI, ToolIconMap, ToolLabels } from '@/components/Toolbar/types'
import { useGlide } from '@/components/ui/motion/useGlide'
import Tip from '@/components/ui/overlay/Tip.vue'
import { glidePills } from '@/theme/motion/glide'
import { toolbarDock } from '@/theme/toolbar-dock'

const {
  tools,
  activeTool,
  flyoutSelections,
  toolIcons,
  toolLabels,
  toolShortcuts,
  ui,
  toolsIdle = false,
  edge = 'bottom',
  moveLabel = ''
} = defineProps<{
  tools: EditorToolDef[]
  activeTool: Tool
  flyoutSelections: ReadonlyMap<Tool, Tool>
  toolIcons: ToolIconMap
  toolLabels: ToolLabels
  toolShortcuts: Record<Tool, string>
  ui?: ToolbarUI
  /**
   * A mode in the end slot, such as comments, is on: no tool shows pressed, so the accent pill
   * moves to that mode's button instead of leaving its white icon on the bare toolbar.
   */
  toolsIdle?: boolean
  /** The edge of the canvas the toolbar sits on; on the left and right it stands vertical. */
  edge?: ToolbarEdge
  /** Name of the grip that drags the toolbar to another edge; without one it stays put. */
  moveLabel?: string
}>()

const emit = defineEmits<{
  setTool: [tool: Tool]
  move: [edge: ToolbarEdge]
}>()

const styles = toolbarDock()
const orientation = computed(() =>
  edge === 'left' || edge === 'right' ? ('vertical' as const) : ('horizontal' as const)
)
const popoverSide = computed(() => TOOLBAR_POPOVER_SIDE[edge])
provideToolbarPopoverSide(popoverSide)

/**
 * Dragging the grip carries the toolbar under the pointer and shows where it can land; letting
 * go puts it on the canvas edge nearest the pointer. A press that barely moves is not a drag.
 */
const DRAG_THRESHOLD = 4
const dock = useTemplateRef<HTMLElement>('dock')
const dragging = ref(false)
const offset = ref({ x: 0, y: 0 })
const hotEdge = ref<ToolbarEdge>(edge)
let start: { x: number; y: number; pointerId: number } | null = null

function canvasArea(): DOMRect | null {
  return dock.value?.parentElement?.getBoundingClientRect() ?? null
}

function onGripDown(event: PointerEvent) {
  if (event.button !== 0) return
  start = { x: event.clientX, y: event.clientY, pointerId: event.pointerId }
  hotEdge.value = edge
  if (event.currentTarget instanceof HTMLElement) {
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  event.preventDefault()
}

function onGripMove(event: PointerEvent) {
  if (!start || event.pointerId !== start.pointerId) return
  const x = event.clientX - start.x
  const y = event.clientY - start.y
  if (!dragging.value && Math.hypot(x, y) < DRAG_THRESHOLD) return
  dragging.value = true
  offset.value = { x, y }
  const area = canvasArea()
  if (area) hotEdge.value = nearestEdge(area, event.clientX, event.clientY)
}

function endDrag(drop: boolean) {
  if (drop && dragging.value && hotEdge.value !== edge) emit('move', hotEdge.value)
  start = null
  dragging.value = false
  offset.value = { x: 0, y: 0 }
}

useEventListener('keydown', (event: KeyboardEvent) => {
  if (dragging.value && event.code === 'Escape') {
    event.stopPropagation()
    endDrag(false)
  }
})

// The active tool's accent pill slides from tool to tool, and a soft one follows the pointer.
const toolbarRoot = useTemplateRef<{ $el: HTMLElement }>('toolbarRoot')
const toolbarElement = computed(() => toolbarRoot.value?.$el ?? null)
useGlide(toolbarElement, {
  items: 'button',
  active: 'button[aria-pressed="true"]',
  pillClass: glidePills.accent
})
useGlide(toolbarElement, { items: 'button', hover: true, pillClass: glidePills.hover })
</script>

<template>
  <div v-if="dragging" :class="styles.zones()" data-slot="toolbar-drop-zones">
    <div
      v-for="zone in TOOLBAR_EDGES"
      :key="zone"
      :data-edge="zone"
      :data-hot="zone === hotEdge || undefined"
      :class="styles.zone()"
    />
  </div>
  <div
    ref="dock"
    data-canvas-obstacle
    data-test-id="toolbar-dock"
    :data-edge="edge"
    :data-dragging="dragging || undefined"
    :class="styles.root()"
    :style="dragging ? { transform: `translate(${offset.x}px, ${offset.y}px)` } : undefined"
  >
    <ToolbarRoot
      ref="toolbarRoot"
      data-test-id="toolbar"
      :orientation="orientation"
      :class="styles.bar()"
    >
      <Tip v-if="moveLabel" :label="moveLabel" :side="popoverSide" :disabled="dragging">
        <ToolbarButton
          data-test-id="toolbar-grip"
          :aria-label="moveLabel"
          :class="styles.grip()"
          @pointerdown="onGripDown"
          @pointermove="onGripMove"
          @pointerup="endDrag(true)"
          @pointercancel="endDrag(false)"
        >
          <icon-hugeicons-drag-drop-vertical :class="styles.gripIcon()" />
        </ToolbarButton>
      </Tip>
      <template v-for="tool in tools" :key="tool.key">
        <Tip
          v-if="tool.flyout && tool.flyout.length > 1"
          :side="popoverSide"
          :label="`${toolLabels[getToolbarToolSelection(tool, activeTool, flyoutSelections)]} (${tool.shortcut})`"
        >
          <ToolFlyout
            :tool="tool"
            :active-tool="activeTool"
            :selected-tool="getToolbarToolSelection(tool, activeTool, flyoutSelections)"
            :tool-icons="toolIcons"
            :tool-labels="toolLabels"
            :tool-shortcuts="toolShortcuts"
            :ui="ui"
            :idle="toolsIdle"
            @select="emit('setTool', $event)"
          />
        </Tip>

        <ToolbarItem v-else v-slot="{ active, actions }" :tool="tool.key">
          <Tip :side="popoverSide" :label="`${toolLabels[tool.key]} (${tool.shortcut})`">
            <ToolButton
              :data-test-id="toolbarToolTestId(tool.key)"
              :icon="toolIcons[tool.key]"
              :label="toolLabels[tool.key]"
              :active="!toolsIdle && (active || isToolbarToolActive(tool, activeTool))"
              :ui="ui"
              @click="actions.select"
            />
          </Tip>
        </ToolbarItem>
      </template>
      <!-- Inserting rather than drawing: commands such as placing an icon. -->
      <span aria-hidden="true" :class="styles.separator()" />
      <slot name="end" />
    </ToolbarRoot>
  </div>
</template>
