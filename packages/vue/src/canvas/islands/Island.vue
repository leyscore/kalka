<script setup lang="ts">
import { computed, shallowRef, useTemplateRef, watch } from 'vue'

import { resolvePlayState } from '@kalka/core/editor'
import { behaviourControls, controlRoles, sceneNodeToDesignDocument } from '@kalka/dom-css/export'

import { renderNode } from '#vue/canvas/islands/render'
import { useShadowContainer } from '#vue/canvas/islands/shadow'
import { createIslandState, instanceStates } from '#vue/canvas/islands/state'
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

const RESET = ':host{all:initial;display:block}*,*::before,*::after{box-sizing:border-box}'
const container = useShadowContainer(useTemplateRef<HTMLElement>('host'), RESET)

/** The island's controls, and what each of its layers is to them. */
const design = computed(() => {
  void editor.state.sceneVersion
  const controls = behaviourControls(editor.graph, rootId)
  return { controls, roles: controlRoles(controls), paths: [...controls.keys()].join('\n') }
})

// An edit that leaves the same controls keeps them as the person set them.
const running = shallowRef(createIslandState(design.value.controls))
watch([() => rootId, () => revision, () => design.value.paths], () => {
  running.value = createIslandState(design.value.controls)
})

/** The layers with every control drawn as it is now, in a copy of the document. */
const shown = computed(() => {
  const states = instanceStates(design.value.controls, running.value)
  const graph = resolvePlayState(editor.graph, rootId, states)
  return { graph, root: sceneNodeToDesignDocument(graph, rootId).children.at(0) }
})

function Layers() {
  const { graph, root } = shown.value
  if (!root) return null
  const { roles } = design.value
  return renderNode({ graph, rootId, roles, state: running.value }, root, '')
}
</script>

<template>
  <div ref="host" :data-island="rootId">
    <Teleport v-if="container" :to="container"><Layers /></Teleport>
  </div>
</template>
