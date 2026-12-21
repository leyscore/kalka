<script setup lang="ts">
import type { SceneNode } from '@kalka/scene-graph'
import { LayoutControlsRoot, useEditor, useI18n } from '@kalka/vue'

import IconButton from '@/components/ui/button/IconButton.vue'
import PanelSection from '@/components/ui/panel/PanelSection.vue'

import ClipContentControl from './ClipContentControl.vue'
import FlexControls from './flex/FlexControls.vue'
import GridCellAlignControl from './grid/GridCellAlignControl.vue'
import GridControls from './grid/GridControls.vue'
import LayoutFlowControl from './LayoutFlowControl.vue'
import PaddingControls from './padding/PaddingControls.vue'
import SizeControls from './size/SizeControls.vue'
import TextResizingControl from './TextResizingControl.vue'

const editor = useEditor()
const { panels } = useI18n()

/** The layers that lay out what they hold; the others only have a size. */
const CONTAINERS: ReadonlySet<SceneNode['type']> = new Set([
  'FRAME',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE'
])
const isContainer = ({ type }: SceneNode) => CONTAINERS.has(type)
const hasAutoLayout = ({ layoutMode }: SceneNode) => layoutMode !== 'NONE'

/** A layer in a grid takes a place in its cell. */
function inGrid({ parentId }: SceneNode): boolean {
  return parentId !== null && editor.getNode(parentId)?.layoutMode === 'GRID'
}

function toggleAutoLayout(layer: SceneNode) {
  if (hasAutoLayout(layer)) editor.setLayoutMode(layer.id, 'NONE')
  else editor.addAutoLayout(layer.id)
}
</script>

<template>
  <LayoutControlsRoot v-slot="{ isFlex, isGrid, node }">
    <PanelSection v-if="node" :label="hasAutoLayout(node) ? panels.autoLayout : panels.layout">
      <template v-if="isContainer(node)" #actions>
        <IconButton
          class="data-[state=on]:bg-accent/15"
          :label="hasAutoLayout(node) ? panels.removeAutoLayout : panels.addAutoLayout"
          :active="hasAutoLayout(node)"
          @click="toggleAutoLayout(node)"
        >
          <icon-hugeicons-layout-panel-top class="size-3.5" />
        </IconButton>
      </template>

      <LayoutFlowControl v-if="isContainer(node)" />
      <TextResizingControl v-if="node.type === 'TEXT'" />
      <div v-else class="mt-2 mb-1 text-[11px] text-muted">{{ panels.dimensions }}</div>
      <SizeControls />
      <GridCellAlignControl v-if="inGrid(node)" />

      <template v-if="isContainer(node)">
        <FlexControls v-if="isFlex" />
        <GridControls v-else-if="isGrid" />
        <PaddingControls v-if="hasAutoLayout(node)" />
        <ClipContentControl />
      </template>
    </PanelSection>
  </LayoutControlsRoot>
</template>
