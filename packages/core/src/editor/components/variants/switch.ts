import { assertNodeEditable } from '#core/editor/capabilities'
import { reapplyInstanceComponentProperties } from '#core/editor/components/properties'
import type { EditorContext } from '#core/editor/types'

import {
  collectVariantOptions,
  findExactVariant,
  setOfVariant,
  variantValues,
  type VariantOptionAvailability,
  type VariantTransitionResult
} from './model'

/** The variant an instance shows, and what tells it apart in its set. */
function shownVariant(ctx: EditorContext, instanceId: string) {
  const instance = ctx.graph.getNode(instanceId)
  if (instance?.type !== 'INSTANCE' || !instance.componentId) return null
  const component = ctx.graph.getNode(instance.componentId)
  const set = setOfVariant(ctx.graph, component)
  if (!component || !set) return null
  return { component, set, values: variantValues(ctx.graph, set.id, component) }
}

/** The values an instance could take for a property, and whether a variant has each with its others. */
export function getVariantOptionAvailability(
  ctx: EditorContext,
  instanceId: string,
  propertyName: string
): VariantOptionAvailability[] {
  const shown = shownVariant(ctx, instanceId)
  if (!shown) return []
  const { set, values } = shown
  const options = collectVariantOptions(ctx.graph, set.id).get(propertyName) ?? []
  return Array.from(options, (value) => ({
    value,
    available: !!findExactVariant(ctx.graph, set.id, { ...values, [propertyName]: value })
  }))
}

/** Shows the variant with another value for one property, keeping what the instance changed. */
export function switchInstanceVariant(
  ctx: EditorContext,
  instanceId: string,
  propertyName: string,
  value: string
): VariantTransitionResult {
  assertNodeEditable(ctx.graph, instanceId)
  const shown = shownVariant(ctx, instanceId)
  if (!shown) return { kind: 'invalid' }
  const requested = { ...shown.values, [propertyName]: value }
  const target = findExactVariant(ctx.graph, shown.set.id, requested)
  if (!target) return { kind: 'unavailable', requested }
  const { id: componentId } = target
  if (componentId === shown.component.id) return { kind: 'unchanged', componentId }

  const show = (variantId: string) => () => {
    ctx.graph.swapInstanceComponent(instanceId, variantId)
    reapplyInstanceComponentProperties(ctx, instanceId)
    ctx.requestRender()
  }
  ctx.undo.execute({
    label: 'Switch variant',
    forward: show(componentId),
    inverse: show(shown.component.id)
  })
  return { kind: 'changed', componentId }
}
