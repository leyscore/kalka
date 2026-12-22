import { sumBy } from 'es-toolkit'

import {
  INTERACTION_STATES,
  type Behaviour,
  type InteractionState,
  type SceneNode
} from '@kalka/scene-graph'

import { recordLayerFields } from '#core/editor/components/layer-fields'
import { VARIANT_SET_PADDING, variantSetProps } from '#core/editor/components/variant-set'
import type { createVariantActions } from '#core/editor/components/variants'
import { wrapSelectionInContainer } from '#core/editor/structure/container-wrap'
import type { EditorContext } from '#core/editor/types'

import { behaviourOn, variantsOf, type BindProperty, type SetBehaviour } from './owner'

/** The variant value a new states property draws each interaction state with. */
const STATE_VALUES: Record<InteractionState, string> = {
  rest: 'Default',
  hover: 'Hover',
  pressed: 'Pressed',
  focus: 'Focus',
  disabled: 'Disabled'
}
/** Names a new states property can take; the first the set does not have is its own. */
const STATE_PROPERTY_NAMES = ['State', 'Interaction', 'Interaction state']
/** Space between variants in a set laid out as a grid. */
const SET_GAP = 20

const tallest = (row: SceneNode[]) => Math.max(...row.map(({ height }) => height))

/** Lays variants out as a grid of equal columns, one row after the other, and fits the set to it. */
function arrangeSet(ctx: EditorContext, setId: string, rows: SceneNode[][]): void {
  const variants = rows.flat()
  const column = Math.max(...variants.map(({ width }) => width)) + SET_GAP
  const columns = Math.max(...rows.map(({ length }) => length))
  const ids = [setId, ...variants.map(({ id }) => id)]
  recordLayerFields(ctx, 'Arrange variants', ids, ['x', 'y', 'width', 'height'], () => {
    let y = VARIANT_SET_PADDING
    for (const row of rows) {
      for (const [index, { id }] of row.entries())
        ctx.graph.updateNode(id, { x: VARIANT_SET_PADDING + index * column, y })
      y += tallest(row) + SET_GAP
    }
    ctx.graph.updateNode(setId, {
      width: VARIANT_SET_PADDING * 2 + columns * column - SET_GAP,
      height: VARIANT_SET_PADDING * 2 + sumBy(rows, tallest) + (rows.length - 1) * SET_GAP
    })
  })
}

/** Gives a behaviour the variants it needs to look different as it changes. */
export function createStateCompletions(
  ctx: EditorContext,
  setBehaviour: SetBehaviour,
  variants: Pick<
    ReturnType<typeof createVariantActions>,
    'addPropertyDefinition' | 'duplicateVariant' | 'setVariantPropertyValue'
  >
) {
  /**
   * The set a behaviour's owner draws its variants in: the owner itself, or, for a lone main
   * component, a new set it becomes the only variant of, which takes over the behaviour.
   */
  function ownSet(owner: SceneNode, behaviour: Behaviour): SceneNode | undefined {
    if (owner.type === 'COMPONENT_SET') return owner
    const parentId = owner.parentId ?? ctx.state.currentPageId
    const look = variantSetProps(ctx.graph, [owner], parentId, 'canvas')
    const setId = wrapSelectionInContainer(ctx, 'COMPONENT_SET', [owner], look)
    if (!setId) return undefined
    setBehaviour(owner.id, null)
    setBehaviour(setId, behaviour)
    return ctx.graph.getNode(setId)
  }

  /**
   * Adds a variant property that every variant the control has takes the first value of, and a
   * copy of each variant for each of the others, ready to restyle, on the variant's row. `bind`
   * returns what of the behaviour holds the property.
   */
  function drawValues(
    ownerId: string,
    label: string,
    names: string[],
    [first, ...others]: [string, ...string[]],
    bind: BindProperty
  ): string | null {
    const found = behaviourOn(ctx, ownerId)
    if (!found) return null
    const { owner, behaviour } = found
    return ctx.undo.runBatch(label, () => {
      const set = ownSet(owner, behaviour)
      const taken = set?.componentPropertyDefinitions.map(({ name }) => name)
      const name = names.find((candidate) => !taken?.includes(candidate))
      const propertyId =
        set && name && variants.addPropertyDefinition(set.id, name, 'VARIANT', first)
      if (!propertyId) return null
      const rows = variantsOf(ctx, set).map((variant) => {
        const copies = others.flatMap((value) => {
          const copy = variants.duplicateVariant(variant.id)
          if (copy) variants.setVariantPropertyValue(copy, propertyId, value)
          return copy ?? []
        })
        return [variant.id, ...copies].flatMap((id) => ctx.graph.getNode(id) ?? [])
      })
      arrangeSet(ctx, set.id, rows)
      setBehaviour(set.id, { ...behaviour, ...bind(behaviour, propertyId) })
      ctx.setSelectedIds(new Set([set.id]))
      return propertyId
    })
  }

  /** Holds a boolean value in a new variant property `name`, with values Off and On. */
  const addBehaviourVariant = (ownerId: string, valueId: string, name: string) =>
    drawValues(
      ownerId,
      `Add ${name} variants`,
      [name],
      ['Off', 'On'],
      ({ booleans }, propertyId) => ({
        booleans: { ...booleans, [valueId]: { propertyId, on: 'On', off: 'Off' } }
      })
    )

  /** Gives a control its interaction states, each a value of a new variant property. */
  const addBehaviourStates = (ownerId: string) => {
    const [rest, ...others] = INTERACTION_STATES
    const values = others.map((state) => STATE_VALUES[state])
    return drawValues(
      ownerId,
      'Add states',
      STATE_PROPERTY_NAMES,
      [STATE_VALUES[rest], ...values],
      (_, propertyId) => ({ states: { propertyId, ...STATE_VALUES } })
    )
  }

  return { addBehaviourVariant, addBehaviourStates }
}
