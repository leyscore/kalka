import {
  applyComponentPropertyValue,
  findComponentPropertyTargets,
  type SceneNode
} from '@kalka/scene-graph'

import {
  readBeforeChanges,
  readLayerFields,
  writeLayerFields,
  type LayerFields
} from '#core/editor/components/layer-fields'
import type { EditorContext } from '#core/editor/types'

import { componentAuthoringContext, componentPropertySources, instanceOfProperty } from './context'
import { shownTextChanges } from './fields'

/**
 * Text typed into a layer a text property drives becomes the property's value, as in Figma:
 * the default when the layer is in the main component, the instance's value when it is in an
 * instance. The caller records the edit itself; this records the property change beside it.
 */
export function applyBoundTextEdit(ctx: EditorContext, nodeId: string, text: string): void {
  const node = ctx.graph.getNode(nodeId)
  const link = node?.componentPropertyReferences.find(({ field }) => field === 'TEXT')
  if (!node || !link) return
  const context = componentAuthoringContext(ctx.graph, nodeId)
  if (context) setDefault(ctx, context.owners, node, link.propertyId, text)
  else setInstanceValue(ctx, node, link.propertyId, text)
}

/** Shows the text on the other layers the property drives, resized as an edit would. */
function othersShowing(sources: { node: SceneNode }[], edited: SceneNode, text: string) {
  return sources
    .filter(({ node }) => node.id !== edited.id && node.type === 'TEXT')
    .map(({ node }): LayerFields[number] => [node.id, shownTextChanges(node, text)])
}

/** Undo steps that write layers, then lay some of them out. */
function writing(ctx: EditorContext, layers: LayerFields, laidOut: string[]) {
  return () => {
    writeLayerFields(ctx.graph, layers)
    for (const id of laidOut) ctx.runLayoutForNode(id)
    ctx.requestRender()
  }
}

function setDefault(
  ctx: EditorContext,
  owners: SceneNode[],
  node: SceneNode,
  propertyId: string,
  defaultValue: string
) {
  const defines = ({ componentPropertyDefinitions: definitions }: SceneNode) =>
    definitions.find(({ id }) => id === propertyId)
  const owner = owners.find(defines)
  const property = owner && defines(owner)
  if (!property || property.defaultValue === defaultValue) return
  const componentPropertyDefinitions = owner.componentPropertyDefinitions.map((definition) =>
    definition === property ? { ...property, defaultValue } : definition
  )
  const sources = componentPropertySources(ctx.graph, owner.id, propertyId)
  const others = othersShowing(sources, node, defaultValue)
  const after: LayerFields = [[owner.id, { componentPropertyDefinitions }], ...others]
  const laidOut = others.map(([id]) => id)
  ctx.undo.execute({
    label: 'Edit text',
    forward: writing(ctx, after, laidOut),
    inverse: writing(ctx, readBeforeChanges(ctx.graph, after), laidOut)
  })
}

function setInstanceValue(ctx: EditorContext, node: SceneNode, propertyId: string, text: string) {
  const scope = instanceOfProperty(ctx.graph, node, propertyId)
  if (!scope) return
  const { instance, definition } = scope
  const readInstance = () =>
    readLayerFields(ctx.graph, [instance.id], ['componentPropertyAssignments', 'instanceOverrides'])
  // Other layers the property drives in this instance change and resize with it, and undo with it.
  const targets = findComponentPropertyTargets(ctx.graph, instance, propertyId)
  const others = othersShowing(targets, node, text)
  const before = [...readInstance(), ...readBeforeChanges(ctx.graph, others)]
  applyComponentPropertyValue(ctx.graph, instance.id, definition, text)
  const after = [...readInstance(), ...others]
  ctx.undo.execute({
    label: 'Edit text',
    forward: writing(ctx, after, [instance.id]),
    inverse: writing(ctx, before, [instance.id])
  })
}
