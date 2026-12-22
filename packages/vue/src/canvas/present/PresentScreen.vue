<script setup lang="ts">
import { isEmptyObject } from 'es-toolkit'
import { computed, useTemplateRef } from 'vue'

import {
  applyPersona,
  personaVariables,
  resolvePlayState,
  type InstanceState,
  type PlayPersona,
  type PresentVariables
} from '@kalka/core/editor'
import { ALL_ANIMATION_KEYFRAMES_CSS, sceneNodeToDesignDocument } from '@kalka/dom-css/export'
import { findLayerByPath, layerPath, type SceneGraph } from '@kalka/scene-graph'

import { renderNode } from '#vue/canvas/islands/render'
import { useShadowContainer } from '#vue/canvas/islands/shadow'
import { useRunningControls } from '#vue/canvas/islands/state'
import { useEditor } from '#vue/editor/context'
import { locale } from '#vue/i18n/locale'

import { usePresentVideos, type PresentMediaEvent } from './media'
import { playsFromCode, useWrittenScreen } from './written'

/**
 * One frame of a presented prototype, a screen or an overlay: its layers as live DOM in a shadow
 * root, as preview islands draw them, with controls running and instances shown in the variants
 * the prototype changed them to. Layers carry their layer path, which the presenter's triggers
 * and smart animate read.
 */
const { rootId, revision, variants, variables, persona, width } = defineProps<{
  rootId: string
  /** A new number resets the controls to their designed state. */
  revision: number
  /** Change to: variant values by the layer path of each changed instance. */
  variants?: Readonly<Record<string, Record<string, string>>>
  /** Variables and modes the prototype set, which bound layers show. */
  variables?: PresentVariables
  /** Who the prototype is seen as; the screen shows their content and modes. */
  persona?: PlayPersona
  /** The width a phone shows the screen at, for the mobile persona. */
  width?: number
}>()
const emit = defineEmits<{
  /** A video of this frame played through a time, or ended. */
  media: [event: PresentMediaEvent]
}>()
const editor = useEditor()

// Layers that play a preset animation play it when their screen shows.
const container = useShadowContainer(
  useTemplateRef<HTMLElement>('host'),
  ALL_ANIMATION_KEYFRAMES_CSS
)
const videos = usePresentVideos((event) => emit('media', event))

const { roles, running, instances } = useRunningControls(
  editor,
  () => rootId,
  () => revision
)

const projection = computed(() => {
  void editor.state.sceneVersion
  const states = new Map<string, InstanceState>(instances.value)
  for (const [path, values] of Object.entries(variants ?? {}))
    states.set(path, {
      ...states.get(path),
      variants: { ...states.get(path)?.variants, ...values }
    })
  const graph = resolvePlayState(
    editor.graph,
    rootId,
    states,
    personaVariables(editor.graph, variables, persona),
    (copy) => applyPersona(copy, rootId, persona, { locale: locale.get(), width })
  )
  // The screen's shadow root has no variables stylesheet, so variables are written as the values
  // this copy resolved them to, in the modes the prototype and the persona chose: a `var()` would
  // be left undefined, and a dark button bound to a colour would lose its fill.
  const [root] = sceneNodeToDesignDocument(graph, rootId, { tokens: false }).children
  return { graph, root }
})

/**
 * The screen's own code plays it when nothing changes its layers: the prototype, its persona and
 * the controls among them are drawn from the layers.
 */
const written = computed(() => {
  void editor.state.sceneVersion
  const node = editor.graph.getNode(rootId)
  const asDesigned =
    (persona ?? 'default') === 'default' &&
    running.value.size === 0 &&
    isEmptyObject(variants ?? {}) &&
    isEmptyObject({ ...variables?.values, ...variables?.modes })
  return node && asDesigned && playsFromCode(editor.graph, node)
    ? { graph: editor.graph, node }
    : null
})
useWrittenScreen(container, () => written.value)

function Layers() {
  if (written.value) return null
  const { graph, root } = projection.value
  if (!root) return null
  const media = (layerId: string) => videos.videoOf(graph, layerId)
  return renderNode({ graph, rootId, roles: roles.value, state: running.value, media }, root, '')
}

/** The layers at an element of this frame, innermost first, as the presenter's graph has them. */
function layersAt(target: EventTarget | null): string[] {
  const { graph } = projection.value
  const ids: string[] = []
  let element = target instanceof Element ? target : null
  while (element && element !== container.value) {
    const path = element.getAttribute('data-layer')
    if (path !== null) {
      const node = path === '' ? graph.getNode(rootId) : findLayerByPath(graph, rootId, path)
      if (node && ids.at(-1) !== node.id) ids.push(node.id)
    }
    element = element.parentElement
  }
  return ids
}

/** The element drawing a layer of this frame. */
function elementOf(nodeId: string): HTMLElement | null {
  const { graph } = projection.value
  const path = nodeId === rootId ? '' : layerPath(graph, rootId, nodeId)
  const found = container.value?.querySelector(`[data-layer="${CSS.escape(path)}"]`)
  return found instanceof HTMLElement ? found : null
}

defineExpose({
  container,
  layersAt,
  elementOf,
  graph: (): SceneGraph => projection.value.graph,
  pathOf: (nodeId: string) => layerPath(projection.value.graph, rootId, nodeId)
})
</script>

<template>
  <div ref="host" :data-present-frame="rootId">
    <Teleport v-if="container" :to="container">
      <Layers />
    </Teleport>
  </div>
</template>
