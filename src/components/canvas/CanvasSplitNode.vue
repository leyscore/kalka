<script setup lang="ts">
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from 'reka-ui'
import { tv } from 'tailwind-variants'

import { useEditorStore } from '@/app/editor/active-store'
import type { CanvasSplitNode } from '@/app/editor/panes/split-tree'
import CanvasPaneHeader from '@/components/canvas/CanvasPaneHeader.vue'
import EditorCanvas from '@/components/EditorCanvas.vue'
import { useSlotClasses } from '@/components/ui/styles'
import splitterTheme from '@/theme/splitter'

/** A canvas of its own, or a row or column of nodes with a handle between each two. */
const { node } = defineProps<{ node: CanvasSplitNode }>()

/** The smallest share of a split a panel can be dragged to, in percent. */
const MIN_PANEL_SHARE = 12

const store = useEditorStore()
const styles = tv(splitterTheme)
const classes = useSlotClasses(
  () => styles({ direction: node.type === 'split' ? node.direction : undefined }),
  () => undefined
)

const keyOf = (child: CanvasSplitNode) => (child.type === 'pane' ? child.paneId : child.id)
</script>

<template>
  <div
    v-if="node.type === 'pane'"
    class="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden"
    :data-pane-id="node.paneId"
  >
    <CanvasPaneHeader v-if="store.visiblePaneCount.value > 1" :pane-id="node.paneId" />
    <EditorCanvas :pane-id="node.paneId" />
  </div>
  <SplitterGroup
    v-else
    :id="node.id"
    class="flex min-h-0 min-w-0 flex-1 overflow-hidden"
    :direction="node.direction"
    @layout="store.setSplitSizes(node.id, $event)"
  >
    <template v-for="(child, index) in node.children" :key="keyOf(child)">
      <SplitterResizeHandle
        v-if="index > 0"
        :id="`${node.id}-handle-${index - 1}`"
        :class="classes.handle"
        :data-split-id="node.id"
      >
        <div :class="classes.divider" />
      </SplitterResizeHandle>
      <SplitterPanel
        :id="`${node.id}-panel-${index}`"
        class="flex min-h-0 min-w-0 overflow-hidden"
        :default-size="node.sizes[index]"
        :min-size="MIN_PANEL_SHARE"
      >
        <CanvasSplitNode :node="child" />
      </SplitterPanel>
    </template>
  </SplitterGroup>
</template>
