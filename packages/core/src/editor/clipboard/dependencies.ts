import { omit } from 'es-toolkit'

import { stylesPageId, type SceneNode } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

import type { ClipboardNodeTree, ClipboardSnapshot } from './snapshot'
import { prepareClipboardVariables, renameLayerReferences, type PastedIds } from './variables'

/** A snapshot's layers, ready to be created in the document they are pasted into. */
type PasteableLayers = Record<'nodes' | 'components', ClipboardNodeTree[]>

/** Copies a style another document defines into this one, under the id `styleId`. */
function addStyle(ctx: EditorContext, definition: SceneNode, styleId: string): SceneNode {
  const { graph } = ctx
  const pageId = stylesPageId(graph)
  return graph.preserveSourceMetadataDuring(() =>
    graph.createNode(definition.type, pageId, {
      ...structuredClone(omit(definition, ['id'])),
      parentId: pageId,
      childIds: [],
      source: { ...definition.source, id: styleId }
    })
  )
}

/** Adds the styles as one undo step, and returns the new id of each by the one it had. */
function importStyles(ctx: EditorContext, definitions: readonly SceneNode[]): PastedIds['styles'] {
  const ids = new Map<string, string>()
  const added: SceneNode[] = []
  for (const definition of definitions) {
    if (!definition.source.id) continue
    const styleId = crypto.randomUUID()
    ids.set(definition.source.id, styleId)
    added.push(structuredClone(addStyle(ctx, definition, styleId)))
  }
  if (added.length === 0) return ids
  ctx.undo.push({
    label: 'Import clipboard styles',
    forward: () =>
      ctx.graph.preserveSourceMetadataDuring(() => {
        for (const style of added) ctx.graph.createNode(style.type, stylesPageId(ctx.graph), style)
      }),
    inverse: () => {
      for (const { id } of added) ctx.graph.deleteNode(id)
    }
  })
  return ids
}

/**
 * Brings what a snapshot's layers need into the document, as undo steps of the running batch,
 * and returns the layers to create. Pasted into the document they were copied from, they find
 * their styles, variables and components there, and only components deleted since come along.
 */
export function importClipboardDependenciesWithUndo(
  ctx: EditorContext,
  snapshot: ClipboardSnapshot
): PasteableLayers {
  const { needs } = snapshot
  const nodes = structuredClone(snapshot.nodes)
  const components = structuredClone(needs.components)
  if (snapshot.sourceRootId === ctx.graph.rootId)
    return { nodes, components: components.filter(({ id }) => !ctx.graph.getNode(id)) }

  const styles = importStyles(ctx, needs.styles)
  const variables = prepareClipboardVariables(ctx.graph, needs.variables)
  ctx.undo.execute({
    label: 'Import clipboard variables',
    forward: variables.add,
    inverse: variables.remove
  })

  const ids: PastedIds = { ...variables.ids, styles }
  const rename = (layer: ClipboardNodeTree) => {
    renameLayerReferences(layer, ids)
    layer.children?.forEach(rename)
  }
  for (const layers of [nodes, components]) layers.forEach(rename)
  return { nodes, components }
}
