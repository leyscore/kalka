import {
  applyComponentPropertyValue,
  componentPropertyDefinitions,
  findComponentPropertyTargets,
  resolveComponentPropertyValue,
  setInstanceOverride
} from '@kalka/scene-graph'
import type {
  ComponentPropertyDefinition,
  ComponentPropertyTarget,
  SceneNode
} from '@kalka/scene-graph'

import { assertNodeEditable } from '#core/editor/capabilities'
import { LAYER_FIELDS } from '#core/editor/components/authoring/fields'
import { readLayerFields, writeLayerFields } from '#core/editor/components/layer-fields'
import { textAutoResizeChanges } from '#core/editor/text/auto-resize'
import type { EditorContext } from '#core/editor/types'

type WithGraph = Pick<EditorContext, 'graph'>

/** The id of the component a swap value names, or the value itself when it is gone. */
const swapId = ({ graph }: WithGraph, value: string): string =>
  resolveComponentPropertyValue(graph, value)?.id ?? value

/** Measures text a property gave new characters, when it sizes itself to them, as Figma does. */
export function measurePropertyText(
  { graph }: WithGraph,
  instanceId: string,
  { id, type }: ComponentPropertyDefinition
): void {
  const instance = graph.getNode(instanceId)
  if (type !== 'TEXT' || !instance) return
  for (const { field, node } of findComponentPropertyTargets(graph, instance, id)) {
    const resized = field === 'TEXT' ? textAutoResizeChanges(node, { text: node.text }) : {}
    if (Object.keys(resized).length > 0) graph.updateNode(node.id, resized)
  }
}

/** Gives an instance its value for a property. False when the value names no component to show. */
function giveValue(
  ctx: WithGraph,
  instanceId: string,
  definition: ComponentPropertyDefinition,
  value: string
): boolean {
  const given = applyComponentPropertyValue(ctx.graph, instanceId, definition, value)
  measurePropertyText(ctx, instanceId, definition)
  return given !== null || definition.type !== 'INSTANCE_SWAP'
}

/** Gives an instance its values again, for the layers it has just got from another component. */
export function reapplyInstanceComponentProperties(ctx: WithGraph, instanceId: string): void {
  const instance = ctx.graph.getNode(instanceId)
  if (instance?.type !== 'INSTANCE') return
  const definitions = componentPropertyDefinitions(ctx.graph, instance)
  for (const [propertyId, value] of Object.entries(instance.componentPropertyAssignments)) {
    const definition = definitions.findLast(({ id }) => id === propertyId)
    if (definition && definition.type !== 'VARIANT') giveValue(ctx, instanceId, definition, value)
  }
}

/** What a layer of an instance shows for the property that drives it. */
function shownValue({ field, node, source }: ComponentPropertyTarget): string {
  if (field === 'SLOT_CONTENT' || field === 'INSTANCE_SWAP')
    return source.componentId ?? node.componentId ?? ''
  return LAYER_FIELDS[field].read(node)
}

/** Makes a layer show again what it did, without making that the instance's own value. */
function showAgain(
  ctx: EditorContext,
  instance: SceneNode,
  { field, node, source }: ComponentPropertyTarget,
  value: string
): void {
  const { graph } = ctx
  if (field === 'VISIBLE') graph.updateNode(node.id, { visible: value === 'true' })
  if (field === 'TEXT' && node.type === 'TEXT') graph.updateNode(node.id, { text: value })
  if (field !== 'INSTANCE_SWAP' || node.type !== 'INSTANCE') return
  const component = resolveComponentPropertyValue(graph, value)
  if (!component) return
  graph.swapInstanceComponent(node.id, component.id)
  const { instanceOverrides } = instance
  setInstanceOverride(instanceOverrides, instance.id, node.id, 'sourceComponentId', source.id)
  graph.updateNode(instance.id, { instanceOverrides })
}

export function createComponentPropertyActions(
  ctx: EditorContext,
  switchVariant: (instanceId: string, propertyName: string, newValue: string) => void
) {
  const instanceAt = (id: string) => {
    const node = ctx.graph.getNode(id)
    return node?.type === 'INSTANCE' ? node : undefined
  }

  function getInstanceComponentPropertyDefinitions(instanceId: string) {
    const instance = instanceAt(instanceId)
    return instance ? componentPropertyDefinitions(ctx.graph, instance) : []
  }

  function getInstanceComponentPropertyValue(
    instanceId: string,
    { id, name, type, defaultValue }: ComponentPropertyDefinition
  ): string {
    const instance = instanceAt(instanceId)
    if (!instance) return defaultValue
    if (type === 'VARIANT') {
      const variant = instance.componentId ? ctx.graph.getNode(instance.componentId) : undefined
      return variant?.componentPropertyValues[name] ?? defaultValue
    }
    const value = instance.componentPropertyAssignments[id] ?? defaultValue
    return type === 'INSTANCE_SWAP' ? swapId(ctx, value) : value
  }

  function setInstanceComponentProperty(instanceId: string, propertyId: string, value: string) {
    const instance = instanceAt(instanceId)
    if (!instance) return
    assertNodeEditable(ctx.graph, instanceId)
    const definition = getInstanceComponentPropertyDefinitions(instanceId).find(
      ({ id }) => id === propertyId
    )
    if (!definition) return
    if (definition.type === 'VARIANT') {
      switchVariant(instanceId, definition.name, value)
      return
    }

    const before = readLayerFields(
      ctx.graph,
      [instanceId],
      ['componentPropertyAssignments', 'instanceOverrides']
    )
    // A property can drive several layers; undo brings each one back to what it showed.
    const assigned = instance.componentPropertyAssignments[propertyId]
    const swapped = definition.type === 'INSTANCE_SWAP' && assigned ? swapId(ctx, assigned) : null
    const shown = findComponentPropertyTargets(ctx.graph, instance, propertyId).map(
      (target) => swapped ?? shownValue(target)
    )
    if (!giveValue(ctx, instanceId, definition, value)) return

    const settle = () => {
      ctx.runLayoutForNode(instanceId)
      ctx.requestRender()
    }
    settle()
    ctx.undo.push({
      label: `Change ${definition.name}`,
      forward: () => {
        giveValue(ctx, instanceId, definition, value)
        settle()
      },
      inverse: () => {
        const live = ctx.graph.getNode(instanceId)
        if (!live) return
        const targets = findComponentPropertyTargets(ctx.graph, live, propertyId)
        writeLayerFields(ctx.graph, before)
        for (const [index, target] of targets.entries())
          showAgain(ctx, live, target, shown[index] ?? '')
        measurePropertyText(ctx, instanceId, definition)
        settle()
      }
    })
  }

  return {
    getInstanceComponentPropertyDefinitions,
    getInstanceComponentPropertyValue,
    reapplyInstanceComponentProperties: (instanceId: string) =>
      reapplyInstanceComponentProperties(ctx, instanceId),
    setInstanceComponentProperty
  }
}
