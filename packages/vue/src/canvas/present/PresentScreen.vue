<script setup lang="ts">
import { computed, h, Teleport, useTemplateRef } from 'vue'

import {
  applyPersona,
  personaVariables,
  resolvePlayState,
  type InstanceState,
  type PlayPersona,
  type PresentVariables
} from '@kalka/core/editor'
import {
  ALL_ANIMATION_KEYFRAMES_CSS,
  layerKeyframesCSS,
  sceneNodeToDesignDocument,
  type DesignNode
} from '@kalka/dom-css/export'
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

/** The screen's own layer and all in it. */
function layersOf(graph: SceneGraph) {
  const root = graph.getNode(rootId)
  return root ? [root, ...graph.flattenTree(rootId).map(({ node }) => node)] : []
}

/** The keys layers have on the timeline, which each document has its own of. */
const keyframes = computed(() => {
  void editor.state.sceneVersion
  return layerKeyframesCSS(layersOf(editor.graph))
})
// Layers that are animated play it when their screen shows.
const container = useShadowContainer(
  useTemplateRef<HTMLElement>('host'),
  () => ALL_ANIMATION_KEYFRAMES_CSS + keyframes.value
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
  return { graph, node: graph.getNode(rootId) }
})

/** The layers as elements, for what is drawn from them rather than from a page's code. */
const drawn = computed(
  () => sceneNodeToDesignDocument(projection.value.graph, rootId, { tokens: false }).children[0]
)

/** A screen kept as it was written plays from its code, as the prototype and its persona change it. */
const written = computed(() => {
  const { graph, node } = projection.value
  if (!node || !playsFromCode(node)) return null
  // A control in another is drawn with it.
  const controls = [...running.value.keys()].filter(
    (path, _at, all) => !all.some((other) => path.startsWith(`${other}/`))
  )
  const clips = layersOf(graph)
    .filter(({ fills }) => fills.some(({ type }) => type === 'VIDEO'))
    .map(({ id }) => (id === rootId ? '' : layerPath(graph, rootId, id)))
  return { graph, node, dark: persona === 'dark', controls, clips }
})
const places = useWrittenScreen(container, () => written.value)

const media = (layerId: string) => videos.videoOf(projection.value.graph, layerId)

function draw(element: DesignNode, parentPath: string) {
  const { graph } = projection.value
  return renderNode(
    { graph, rootId, roles: roles.value, state: running.value, media },
    element,
    parentPath
  )
}

/** The element drawing the layer at a path, among those of `node`. */
function elementAt(node: DesignNode | undefined, path: string): DesignNode | undefined {
  if (node?.type !== 'element') return undefined
  const { graph } = projection.value
  const layer = node.sourceSceneNodeId
  if (layer && (layer === rootId ? '' : layerPath(graph, rootId, layer)) === path) return node
  for (const child of node.children) {
    const found = elementAt(child, path)
    if (found) return found
  }
  return undefined
}

/** What runs in a place of a page: a control, or the clip behind a layer. */
function drawPlace(path: string) {
  if (running.value.has(path)) {
    const element = elementAt(drawn.value, path)
    return element ? draw(element, path.split('/').slice(0, -1).join('/')) : null
  }
  const { graph } = projection.value
  const layer = path === '' ? graph.getNode(rootId) : findLayerByPath(graph, rootId, path)
  return layer ? media(layer.id) : null
}

function Layers() {
  if (written.value)
    return [...places.value].map(([path, place]) =>
      h(Teleport, { key: path, to: place }, [drawPlace(path)])
    )
  return drawn.value ? draw(drawn.value, '') : null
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
