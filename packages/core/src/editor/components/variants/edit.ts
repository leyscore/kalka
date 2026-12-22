import { pick } from 'es-toolkit/object'

import type { ComponentPropertyDefinition, SceneNode } from '@kalka/scene-graph'
import { buildVariantName } from '@kalka/scene-graph/variant-name'

import { assertNodeEditable } from '#core/editor/capabilities'
import type { EditorContext } from '#core/editor/types'

import {
  collectVariantOptions,
  getComponentSet,
  getComponentSetVariants,
  variantValues
} from './model'

/** The set, once it and all its variants are known to be editable: this throws if one is not. */
export function editableSet(ctx: EditorContext, setId: string): SceneNode | undefined {
  assertNodeEditable(ctx.graph, setId)
  for (const { id } of getComponentSetVariants(ctx.graph, setId)) assertNodeEditable(ctx.graph, id)
  return getComponentSet(ctx.graph, setId)
}

/**
 * Runs a change to a set's properties, and to what its variants are worth for them, as one undo
 * step.
 */
export function editVariantSet(
  ctx: EditorContext,
  setId: string,
  label: string,
  change: () => void
): void {
  /** What to write on the set and each variant for them to be as they are now. */
  const read = (): [string, Partial<SceneNode>][] => {
    const set = getComponentSet(ctx.graph, setId)
    if (!set) return []
    return [
      [setId, structuredClone(pick(set, ['componentPropertyDefinitions']))],
      ...getComponentSetVariants(ctx.graph, setId).map((variant): [string, Partial<SceneNode>] => [
        variant.id,
        structuredClone(pick(variant, ['componentPropertyValues', 'name']))
      ])
    ]
  }
  const write = (state: ReturnType<typeof read>) => () => {
    for (const [id, fields] of state)
      if (ctx.graph.getNode(id)) ctx.graph.updateNode(id, structuredClone(fields))
    ctx.requestRender()
  }
  const before = read()
  change()
  ctx.undo.push({ label, forward: write(read()), inverse: write(before) })
  ctx.requestRender()
}

/** Changes one property of a set, leaving the others as they are. */
export function changeDefinition(
  ctx: EditorContext,
  set: SceneNode,
  propertyId: string,
  change: (definition: ComponentPropertyDefinition) => Partial<ComponentPropertyDefinition>
): void {
  ctx.graph.updateNode(set.id, {
    componentPropertyDefinitions: set.componentPropertyDefinitions.map((definition) =>
      definition.id === propertyId ? { ...definition, ...change(definition) } : definition
    )
  })
}

/** The name of a variant with these values, listed in the order of the set's properties. */
export function variantName(
  ctx: EditorContext,
  setId: string,
  componentPropertyValues: Record<string, string>
): string | undefined {
  const values = variantValues(ctx.graph, setId, { componentPropertyValues })
  return Object.keys(values).length > 0 ? buildVariantName(values) : undefined
}

/** Gives a variant its values, and the name that goes with them. */
export function setVariantValues(
  ctx: EditorContext,
  setId: string,
  variantId: string,
  componentPropertyValues: Record<string, string>
): void {
  const name = variantName(ctx, setId, componentPropertyValues)
  const changes = name === undefined ? {} : { name }
  ctx.graph.updateNode(variantId, { componentPropertyValues, ...changes })
}

/**
 * Brings a set's variant options in line with its variants: values a variant uses are added.
 * `released` names values a change just took off a variant, by property name; one that no variant
 * uses any more leaves the property, as in Figma.
 */
export function refreshVariantOptions(
  ctx: EditorContext,
  setId: string,
  released: Readonly<Record<string, string | undefined>> = {}
): void {
  const set = getComponentSet(ctx.graph, setId)
  if (!set) return
  const used = collectVariantOptions(ctx.graph, setId)
  ctx.graph.updateNode(setId, {
    componentPropertyDefinitions: set.componentPropertyDefinitions.map((definition) => {
      const { name, type, variantOptions = [], defaultValue } = definition
      if (type !== 'VARIANT') return definition
      const values = used.get(name) ?? new Set<string>()
      const kept = variantOptions.filter((value) => value !== released[name] || values.has(value))
      const options = [...kept, ...[...values].filter((value) => !variantOptions.includes(value))]
      return {
        ...definition,
        variantOptions: options,
        defaultValue: options.includes(defaultValue) ? defaultValue : (options.at(0) ?? '')
      }
    })
  })
}
