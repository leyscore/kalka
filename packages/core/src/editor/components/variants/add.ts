import { pick } from 'es-toolkit/object'

import {
  createComponentPropertyId,
  type ComponentPropertyDefinition,
  type SceneNode
} from '@kalka/scene-graph'
import { buildVariantName } from '@kalka/scene-graph/variant-name'

import { assertNodeEditable } from '#core/editor/capabilities'
import { VARIANT_SET_PADDING, variantSetProps } from '#core/editor/components/variant-set'
import { restoreSubtree, snapshotSubtree } from '#core/editor/history/subtree'
import { wrapSelectionInContainer } from '#core/editor/structure/container-wrap'
import type { EditorContext } from '#core/editor/types'

import {
  getComponentSet,
  getComponentSetVariants,
  getVariantDefinitions,
  getVariantOptions,
  setOfVariant,
  variantValues
} from './model'

/** Figma names a set's first variant property `Property 1` and its first value `Default`. */
const FIRST_PROPERTY = 'Property 1'
const FIRST_VALUE = 'Default'

/**
 * Puts a component in a new set, named after it, which gets its properties. The component is the
 * set's first variant and still the one that its instances show.
 */
function wrapInVariantSet(ctx: EditorContext, component: SceneNode): string | null {
  const parentId = component.parentId ?? ctx.state.currentPageId
  const look = variantSetProps(ctx.graph, [component], parentId, 'canvas')
  const setId = wrapSelectionInContainer(ctx, 'COMPONENT_SET', [component], look)
  const set = setId ? ctx.graph.getNode(setId) : undefined
  if (!set) return null
  const values = { [FIRST_PROPERTY]: FIRST_VALUE }
  const own = structuredClone(
    pick(component, ['name', 'componentPropertyValues', 'componentPropertyDefinitions'])
  )
  const setBefore = structuredClone(set.componentPropertyDefinitions)
  const property: ComponentPropertyDefinition = {
    id: createComponentPropertyId(),
    name: FIRST_PROPERTY,
    type: 'VARIANT',
    defaultValue: FIRST_VALUE,
    variantOptions: [FIRST_VALUE]
  }
  const write = (definitions: typeof setBefore, fields: Partial<SceneNode>) => () => {
    ctx.graph.updateNode(set.id, { componentPropertyDefinitions: structuredClone(definitions) })
    ctx.graph.updateNode(component.id, structuredClone(fields))
    ctx.requestRender()
  }
  ctx.undo.execute({
    label: 'Add variant',
    forward: write([property, ...own.componentPropertyDefinitions], {
      name: buildVariantName(values),
      componentPropertyValues: values,
      componentPropertyDefinitions: []
    }),
    inverse: write(setBefore, own)
  })
  return set.id
}

/** The first `Variant2`, `Variant3`, … no variant of the property uses yet, as Figma names them. */
function nextVariantValue(options: readonly string[]): string {
  for (let index = 2; ; index++) {
    const value = `Variant${index}`
    if (!options.includes(value)) return value
  }
}

/**
 * Adds a copy of a variant to its set, under the others, and makes the set larger for it; auto
 * layout sees to both itself. `nextValue` gives the copy a new value for the first property.
 * Without it, the copy has the values of the source, and the caller has to change them.
 */
function appendVariant(
  ctx: EditorContext,
  setId: string,
  source: SceneNode,
  nextValue: boolean
): string | undefined {
  const { graph } = ctx
  const set = getComponentSet(graph, setId)
  const property = nextValue ? getVariantDefinitions(graph, setId).at(0) : undefined
  if (!set || (nextValue && !property)) return undefined
  assertNodeEditable(graph, source.id)

  const added = property && nextVariantValue(getVariantOptions(graph, setId, property.id))
  const componentPropertyValues = {
    ...source.componentPropertyValues,
    ...(property && added ? { [property.name]: added } : {})
  }
  const free = set.layoutMode === 'NONE'
  const bottom = Math.max(...getComponentSetVariants(graph, setId).map((it) => it.y + it.height))
  const copy = graph.cloneTree(source.id, setId, {
    name: buildVariantName(variantValues(graph, setId, { componentPropertyValues })),
    componentPropertyValues,
    // A new layer has no geometry a file saved for it; the source's would pin it in place.
    derivedLayout: null,
    x: source.x,
    y: free ? bottom + VARIANT_SET_PADDING : source.y
  })
  if (!copy) return undefined

  const before = structuredClone(
    pick(set, ['componentPropertyDefinitions', 'width', 'height', 'derivedLayout'])
  )
  // Auto layout sizes the set and places the copy; the stored size is only a starting point.
  const room = free
    ? {
        width: Math.max(set.width, copy.x + copy.width + VARIANT_SET_PADDING),
        height: Math.max(set.height, copy.y + copy.height + VARIANT_SET_PADDING)
      }
    : { derivedLayout: null }
  const after: typeof before = {
    ...before,
    ...room,
    componentPropertyDefinitions: before.componentPropertyDefinitions.map((definition) =>
      added && definition.id === property.id
        ? { ...definition, variantOptions: [...(definition.variantOptions ?? []), added] }
        : definition
    )
  }
  const fit = (fields: typeof before, selected: string) => {
    graph.updateNode(setId, structuredClone(fields))
    if (!free) ctx.runLayoutForNode(setId)
    ctx.setSelectedIds(new Set([selected]))
    ctx.requestRender()
  }
  fit(after, copy.id)
  const layers = snapshotSubtree(graph, copy.id)
  ctx.undo.push({
    label: 'Add variant',
    forward: () => {
      restoreSubtree(ctx.graph, layers, copy.id, setId)
      fit(after, copy.id)
    },
    inverse: () => {
      ctx.graph.deleteNode(copy.id)
      fit(before, source.id)
    }
  })
  return copy.id
}

/**
 * Adds a variant like the component, or like the last one of a set, and selects it. A component in
 * no set gets one, as in Figma.
 */
export function addVariant(ctx: EditorContext, nodeId: string): string | undefined {
  const node = ctx.graph.getNode(nodeId)
  if (node?.type !== 'COMPONENT' && node?.type !== 'COMPONENT_SET') return undefined
  assertNodeEditable(ctx.graph, nodeId)
  return ctx.undo.runBatch('Add variant', () => {
    if (node.type === 'COMPONENT_SET') {
      const last = getComponentSetVariants(ctx.graph, nodeId).at(-1)
      return last && appendVariant(ctx, nodeId, last, true)
    }
    const setId = setOfVariant(ctx.graph, node)?.id ?? wrapInVariantSet(ctx, node)
    return setId ? appendVariant(ctx, setId, node, true) : undefined
  })
}

/** A copy of a variant with its values, below the set's last variant, for the caller to set. */
export function duplicateVariant(ctx: EditorContext, variantId: string): string | undefined {
  const variant = ctx.graph.getNode(variantId)
  const set = setOfVariant(ctx.graph, variant)
  return variant && set && appendVariant(ctx, set.id, variant, false)
}

/** Deletes a variant and selects its set, which keeps at least one. */
export function removeVariant(ctx: EditorContext, variantId: string): boolean {
  assertNodeEditable(ctx.graph, variantId)
  const setId = setOfVariant(ctx.graph, ctx.graph.getNode(variantId))?.id
  if (!setId || getComponentSetVariants(ctx.graph, setId).length < 2) return false
  const layers = snapshotSubtree(ctx.graph, variantId)
  const select = (id: string) => {
    ctx.setSelectedIds(new Set([id]))
    ctx.requestRender()
  }
  ctx.undo.execute({
    label: 'Remove variant',
    forward: () => {
      ctx.graph.deleteNode(variantId)
      select(setId)
    },
    inverse: () => {
      restoreSubtree(ctx.graph, layers, variantId, setId)
      select(variantId)
    }
  })
  return true
}
