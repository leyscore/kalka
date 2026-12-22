<script setup lang="ts">
import { useEditorStore } from '@/app/editor/active-store'
import CanvasSplitNode from '@/components/canvas/CanvasSplitNode.vue'

/** Every canvas of the document: one, or as many as the view is split into. */
const store = useEditorStore()
</script>

<template>
  <div data-slot="canvas-split-root" class="relative flex min-h-0 min-w-0 flex-1 overflow-hidden">
    <CanvasSplitNode :node="store.splitTree.value" />
  </div>
</template>
