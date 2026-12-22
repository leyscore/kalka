import { computed, shallowRef } from 'vue'

import {
  getSharedStyles,
  sharedStyleRefKey,
  sharedStyleTypeForKind,
  supportsSharedStyle,
  type SceneNode,
  type SharedStyleKind
} from '@kalka/scene-graph'

import { useNodeProps } from '#vue/controls/node-props/use'
import {
  groupSharedStyles,
  sharedStyleDetachPatch,
  sharedStylePatch
} from '#vue/controls/shared-style/model'
import { useEditor } from '#vue/editor/context'
import { useEditorEvent } from '#vue/editor/events/use'
import { useI18n } from '#vue/i18n'

/**
 * The document's styles of one kind, kept current as their definitions change, with the actions
 * that manage them. It does not depend on the selection, so the Local styles list uses it too.
 */
export function useSharedStyles(kind: SharedStyleKind) {
  const store = useEditor()
  const { variables: messages } = useI18n()
  // The document's styles are a walk of every layer: it runs again only after an edit to a style
  // layer, not after every edit, such as each keystroke in a text.
  const stylesRevision = shallowRef(0)
  const styles = computed(() => {
    void stylesRevision.value
    return getSharedStyles(store.graph, kind)
  })
  const isStyle = (id: string) => styles.value.some((style) => style.nodeId === id)
  const refresh = () => stylesRevision.value++
  useEditorEvent('graph:replaced', refresh)
  useEditorEvent('node:created', (node) => {
    if (node.sharedStyleType) refresh()
  })
  useEditorEvent('nodes:loaded', refresh)
  useEditorEvent('node:deleted', (id) => {
    if (isStyle(id)) refresh()
  })
  useEditorEvent('node:reordered', (id) => {
    if (isStyle(id)) refresh()
  })
  useEditorEvent('node:updated', (id, changes) => {
    if ('sharedStyleType' in changes || 'source' in changes || isStyle(id)) refresh()
  })

  /** The layer that defines a style, which holds its values. */
  function definition(styleNodeId: string): SceneNode | null {
    void stylesRevision.value
    const node = store.graph.getNode(styleNodeId)
    // A copy, so a component given it sees a new value after each change.
    return node ? { ...node } : null
  }

  return {
    styles,
    groups: computed(() => groupSharedStyles(styles.value)),
    definition,
    rename: (styleNodeId: string, name: string) => store.renameSharedStyle(styleNodeId, name),
    // A copy is told apart from its original in the list, as a duplicated variable is.
    duplicate: (styleNodeId: string) => {
      const name = store.graph.getNode(styleNodeId)?.name
      return store.duplicateSharedStyle(
        styleNodeId,
        name ? messages.value.duplicateName({ name }) : undefined
      )
    },
    remove: (styleNodeId: string) => store.deleteSharedStyle(styleNodeId),
    move: (styleNodeId: string, targetNodeId: string, placement: 'before' | 'after') =>
      store.moveSharedStyle(styleNodeId, targetNodeId, placement)
  }
}

/** The style of one kind that the selected layers follow, and how to change it. */
export function useSharedStyleBinding(kind: SharedStyleKind) {
  const { store, nodes, merged } = useNodeProps()
  const { styles, definition } = useSharedStyles(kind)
  /** Whether every selected layer can follow such a style. */
  const active = computed(
    () => nodes.value.length > 0 && nodes.value.every((layer) => supportsSharedStyle(layer, kind))
  )

  function patchLayers(label: string, patch: (layer: SceneNode) => Partial<SceneNode>): void {
    if (!active.value) return
    const layers = nodes.value
    const apply = () => {
      for (const layer of layers) store.updateNodeWithUndo(layer.id, patch(layer), label)
    }
    if (layers.length > 1) store.undo.runBatch(label, apply)
    else apply()
  }

  return {
    kind,
    active,
    /** The followed style, or MIXED. */
    styleId: computed(() => merged(sharedStyleRefKey(kind))),
    styles,
    definition,

    bind: (styleId: string): void => {
      const style = styles.value.find(({ id }) => id === styleId)
      const source = style && store.graph.getNode(style.nodeId)
      if (source?.sharedStyleType !== sharedStyleTypeForKind(kind)) return
      patchLayers(`Apply ${kind} style`, (layer) => sharedStylePatch(kind, layer, styleId, source))
    },
    /** The layers keep how they look, but no longer change with the style. */
    unbind: (): void => patchLayers(`Detach ${kind} style`, () => sharedStyleDetachPatch(kind)),
    /** Makes a style of how the selected layers look, which they then follow. */
    createStyle: (name: string) => {
      const ids = nodes.value.map(({ id }) => id)
      return active.value ? store.createSharedStyle(kind, name, ids) : null
    }
  }
}
