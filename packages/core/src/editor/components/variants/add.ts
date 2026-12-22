import { pick } from 'es-toolkit/object'

import { createComponentPropertyId, type SceneNode } from '@kalka/scene-graph'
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
 * Make a standalone component the first variant of a new set, as Figma's Add variant does: the
 * set is named after it and padded like Combine as variants, the component keeps its node so its
 * instances follow it, and its own properties move to the set.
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
  const property = {
    id: createComponentPropertyId(),
    name: FIRST_PROPERTY,
    type: 'VARIANT',
    defaultValue: FIRST_VALUE,
    variantOptions: [FIRST_VALUE]
  } as const
  const write = (definitions: typeof setBefore, fields: Partial<SceneNode>) => () => {
    ctx.graph.updateNode(set.id, { componentPropertyDefinitions: structuredClone(definitions) })
    ctx.graph.updateNode(component.id, structuredClone(fields))
    ctx.requestRender()
  }
  ctx.undo.execute({
    label: 'Add variant',
    forward: write(
      [{ ...property, variantOptions: [FIRST_VALUE] }, ...own.componentPropertyDefinitions],
      {
        name: buildVariantName(values),
        componentPropertyValues: values,
        componentPropertyDefinitions: []
      }
    ),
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
 * Copy `source` after the set's last variant. A set with auto layout places the copy itself; one
 * without, as Figma makes them, gets it 20 below the last variant and grows to hold it. With
 * `nextValue`, the copy takes the next free value of the set's first variant property, as Figma's
 * Add variant does; without, it keeps the source's values for the caller to change.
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
      const root = layers.get(copy.id)
      if (root) restoreSubtree(ctx.graph, root, setId, layers)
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
 * Figma's Add variant. A standalone component becomes a set first; a variant is copied as is,
 * and a set copies its last variant. The copy is selected.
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
      const root = layers.get(variantId)
      if (root) restoreSubtree(ctx.graph, root, setId, layers)
      select(variantId)
    }
  })
  return true
}
