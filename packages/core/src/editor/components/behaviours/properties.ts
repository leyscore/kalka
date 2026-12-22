import { createComponentPropertyId, createSlotProperty, type SceneNode } from '@kalka/scene-graph'

import { ownLayers } from '#core/editor/components/authoring/context'
import { recordSubtreeEdit } from '#core/editor/components/slots/history'
import type { EditorContext } from '#core/editor/types'

import { behaviourOn, variantsOf, type BindProperty, type SetBehaviour } from './owner'

/** Space between a variant's edges and a layer made in it. */
const INSET = 12

/** The room a variant has for a layer inset on every side. */
const roomIn = ({ width, height }: SceneNode) => ({
  width: Math.max(1, width - INSET * 2),
  height: Math.max(1, height - INSET * 2)
})

/** Gives a behaviour the text properties and the slots it needs, and the layers they show in. */
export function createPropertyCompletions(ctx: EditorContext, setBehaviour: SetBehaviour) {
  /**
   * Adds a property to a behaviour's owner and binds it: `make` adds it with its layers under the
   * new id, and `bind` returns the behaviour that holds the id.
   */
  function complete(
    ownerId: string,
    label: string,
    make: (variants: SceneNode[], propertyId: string) => void,
    bind: BindProperty
  ): string | null {
    const found = behaviourOn(ctx, ownerId)
    if (!found) return null
    const { owner, behaviour } = found
    const propertyId = createComponentPropertyId()
    ctx.undo.runBatch(label, () => {
      recordSubtreeEdit(ctx, label, [ownerId], () => make(variantsOf(ctx, owner), propertyId))
      setBehaviour(ownerId, { ...behaviour, ...bind(behaviour, propertyId) })
    })
    return propertyId
  }

  /** The first text of a variant that no property shows yet, or a new one inset in it. */
  function textToShow(variant: SceneNode, name: string): SceneNode {
    const free = ownLayers(ctx.graph, variant.id).find(
      ({ type, componentPropertyReferences: links }) =>
        type === 'TEXT' && !links.some(({ field }) => field === 'TEXT')
    )
    return (
      free ??
      ctx.graph.createNode('TEXT', variant.id, {
        name,
        text: name,
        x: INSET,
        y: INSET,
        width: roomIn(variant).width,
        height: 16,
        fontSize: 14,
        textAutoResize: 'HEIGHT'
      })
    )
  }

  /** Shows a text value through a new text property, in one text of each variant. */
  function addBehaviourText(ownerId: string, valueId: string, name: string): string | null {
    const make = (variants: SceneNode[], propertyId: string) => {
      const texts = variants.map((variant) => textToShow(variant, name))
      for (const { id, componentPropertyReferences: links } of texts)
        ctx.graph.updateNode(id, {
          componentPropertyReferences: [...links, { propertyId, field: 'TEXT' }]
        })
      const defaultValue = texts.findLast(({ text }) => text)?.text ?? name
      const definitions = ctx.graph.getNode(ownerId)?.componentPropertyDefinitions ?? []
      ctx.graph.updateNode(ownerId, {
        componentPropertyDefinitions: [
          ...definitions,
          { id: propertyId, name, type: 'TEXT', defaultValue }
        ]
      })
    }
    return complete(ownerId, `Add ${name} text`, make, ({ texts }, propertyId) => ({
      texts: { ...texts, [valueId]: { propertyId } }
    }))
  }

  /**
   * Makes a new frame the slot for a part named `name`: in the main component, or in each
   * variant of a set, all under one slot id so the part is the same slot in every state.
   */
  function addBehaviourPart(ownerId: string, partId: string, name: string): string | null {
    const make = (variants: SceneNode[], propertyId: string) => {
      for (const variant of variants) {
        const room = roomIn(variant)
        const frame = ctx.graph.createNode('FRAME', variant.id, {
          name,
          x: INSET,
          y: INSET,
          width: Math.min(room.width, 48),
          height: Math.min(room.height, 24),
          fills: []
        })
        createSlotProperty(ctx.graph, frame.id, propertyId)
      }
    }
    return complete(ownerId, `Add ${name} slot`, make, ({ parts }, propertyId) => ({
      parts: { ...parts, [partId]: propertyId }
    }))
  }

  return { addBehaviourText, addBehaviourPart }
}
