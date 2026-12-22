<script setup lang="ts">
import { computed, useTemplateRef } from 'vue'

import { resolvePlayState } from '@kalka/core/editor'
import { sceneNodeToDesignDocument } from '@kalka/dom-css/export'

import { renderNode } from '#vue/canvas/islands/render'
import { useShadowContainer } from '#vue/canvas/islands/shadow'
import { useRunningControls } from '#vue/canvas/islands/state'
import { useEditor } from '#vue/editor/context'

/**
 * One live island: a top-level layer that holds controls, rendered as DOM in its own shadow
 * root, with each control running as its Reka UI component. The design's variants draw the
 * controls' states; the document never changes.
 */
const { rootId, revision } = defineProps<{
  rootId: string
  /** Changing it starts every control again as designed. */
  revision: number
}>()

const editor = useEditor()
const container = useShadowContainer(useTemplateRef<HTMLElement>('host'))

const { roles, running, instances } = useRunningControls(
  editor,
  () => rootId,
  () => revision
)

/** The layers with every control drawn as it is now, in a copy of the document. */
const shown = computed(() => {
  void editor.state.sceneVersion
  const graph = resolvePlayState(editor.graph, rootId, instances.value)
  return { graph, root: sceneNodeToDesignDocument(graph, rootId).children.at(0) }
})

function Layers() {
  const { graph, root } = shown.value
  if (!root) return null
  return renderNode({ graph, rootId, roles: roles.value, state: running.value }, root, '')
}
</script>

<template>
  <div ref="host" :data-island="rootId">
    <Teleport v-if="container" :to="container"><Layers /></Teleport>
  </div>
</template>
