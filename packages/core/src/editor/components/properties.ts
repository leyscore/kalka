import {
  applyComponentPropertyValue,
  componentPropertyDefinitions,
  findComponentPropertyTargets,
  resolveComponentPropertyValue
} from '@kalka/scene-graph'
import type { ComponentPropertyDefinition, ComponentPropertyTarget } from '@kalka/scene-graph'

import { assertNodeEditable } from '#core/editor/capabilities'
import { LAYER_FIELDS } from '#core/editor/components/authoring/fields'
import {
  readLayerFields,
  recordLayerFields,
  writeLayerFields
} from '#core/editor/components/layer-fields'
import { recordSubtreeEdit } from '#core/editor/components/slots/history'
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

/** What an instance keeps of the values it was given. */
const GIVEN_FIELDS = ['componentPropertyAssignments', 'instanceOverrides'] as const

/** Gives an instance its value for a property. */
function giveValue(
  ctx: WithGraph,
  instanceId: string,
  definition: ComponentPropertyDefinition,
  value: string
): void {
  applyComponentPropertyValue(ctx.graph, instanceId, definition, value)
  measurePropertyText(ctx, instanceId, definition)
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
function shownValue({ field, node }: ComponentPropertyTarget): string {
  return field === 'SLOT_CONTENT' ? '' : LAYER_FIELDS[field].read(node)
}

/** Makes a layer show again what it did, without making that the instance's own value. */
function showAgain(
  { graph }: WithGraph,
  { field, node }: ComponentPropertyTarget,
  value: string
): void {
  if (field === 'VISIBLE') graph.updateNode(node.id, { visible: value === 'true' })
  if (field === 'TEXT' && node.type === 'TEXT') graph.updateNode(node.id, { text: value })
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
    const label = `Change ${definition.name}`
    if (definition.type === 'INSTANCE_SWAP') {
      if (!resolveComponentPropertyValue(ctx.graph, value)) return
      const swapped = findComponentPropertyTargets(ctx.graph, instance, propertyId).map(
        ({ node }) => node.id
      )
      // A swap makes the layers of a nested instance again. Undo has to bring back the ones there
      // were, as only those still follow the main component.
      ctx.undo.runBatch(label, () =>
        recordLayerFields(ctx, label, [instanceId], GIVEN_FIELDS, () =>
          recordSubtreeEdit(ctx, label, swapped, () =>
            giveValue(ctx, instanceId, definition, value)
          )
        )
      )
      ctx.runLayoutForNode(instanceId)
      return
    }

    const before = readLayerFields(ctx.graph, [instanceId], GIVEN_FIELDS)
    // A property can drive several layers; undo brings each one back to what it showed.
    const shown = findComponentPropertyTargets(ctx.graph, instance, propertyId).map(shownValue)
    giveValue(ctx, instanceId, definition, value)

    const settle = () => {
      ctx.runLayoutForNode(instanceId)
      ctx.requestRender()
    }
    settle()
    ctx.undo.push({
      label,
      forward: () => {
        giveValue(ctx, instanceId, definition, value)
        settle()
      },
      inverse: () => {
        const live = ctx.graph.getNode(instanceId)
        if (!live) return
        const targets = findComponentPropertyTargets(ctx.graph, live, propertyId)
        writeLayerFields(ctx.graph, before)
        for (const [index, target] of targets.entries()) showAgain(ctx, target, shown[index] ?? '')
        measurePropertyText(ctx, instanceId, definition)
        settle()
      }
    })
  }

  return {
    getInstanceComponentPropertyDefinitions,
    getInstanceComponentPropertyValue,
    setInstanceComponentProperty
  }
}
