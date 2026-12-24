import type { ComponentPropertyType } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

import { addVariant, duplicateVariant, removeVariant } from './add'
import {
  collectVariantOptions,
  findVariantByValues,
  getComponentSet,
  getComponentSetVariantConflicts,
  getDefaultVariantForComponentSet,
  getVariantOptions,
  validateComponentSet,
  type VariantMutationResult
} from './model'
import { EditedVariantSet, setHolding } from './set'
import { getVariantOptionAvailability, switchInstanceVariant } from './switch'

export type {
  VariantConflict,
  VariantMutationResult,
  VariantOptionAvailability,
  VariantTransitionResult,
  VariantValidationIssue
} from './model'

/**
 * Variant authoring on component sets: their properties and the values of each (in `set`), their
 * variants (in `add`), and which one an instance shows (in `switch`). Each
 * edit is one undo step.
 */
export function createVariantActions(ctx: EditorContext) {
  /** A command run on this editor. */
  const edit =
    <Args extends unknown[], Result>(command: (ctx: EditorContext, ...args: Args) => Result) =>
    (...args: Args): Result =>
      command(ctx, ...args)
  /** A question about the document this editor has open at the time. */
  const ask =
    <Args extends unknown[], Result>(
      question: (graph: EditorContext['graph'], ...args: Args) => Result
    ) =>
    (...args: Args): Result =>
      question(ctx.graph, ...args)

  const set = (id: string) => EditedVariantSet.open(ctx, id)

  return {
    getComponentSetPropertyDefs: (setId: string) =>
      getComponentSet(ctx.graph, setId)?.componentPropertyDefinitions ?? [],
    collectVariantOptions: ask(collectVariantOptions),
    getVariantOptions: ask(getVariantOptions),
    findVariantByValues: ask(findVariantByValues),
    getDefaultVariantForComponentSet: ask(getDefaultVariantForComponentSet),
    getComponentSetVariantConflicts: ask(getComponentSetVariantConflicts),
    validateComponentSet: ask(validateComponentSet),

    addPropertyDefinition: (
      setId: string,
      name: string,
      type: ComponentPropertyType = 'VARIANT',
      defaultValue = ''
    ) => set(setId)?.addProperty(name, type, defaultValue),
    removePropertyDefinition: (setId: string, id: string) =>
      set(setId)?.removeProperty(id) ?? false,
    renamePropertyDefinition: (setId: string, id: string, name: string) =>
      set(setId)?.renameProperty(id, name) ?? false,
    reorderPropertyDefinitions: (setId: string, ids: string[]) =>
      set(setId)?.orderProperties(ids) ?? false,

    addVariantValue: (setId: string, propertyId: string, value: string) =>
      set(setId)?.addValue(propertyId, value) ?? false,
    /** The variants that have the value take `heir`, which they need one of the others for. */
    removeVariantValue: (
      setId: string,
      propertyId: string,
      value: string,
      heir?: string
    ): VariantMutationResult =>
      set(setId)?.removeValue(propertyId, value, heir) ?? { kind: 'invalid' },
    renameVariantValue: (setId: string, propertyId: string, from: string, to: string) =>
      set(setId)?.renameValue(propertyId, from, to) ?? false,
    reorderVariantValues: (setId: string, propertyId: string, values: string[]) =>
      set(setId)?.orderValues(propertyId, values) ?? false,
    setVariantPropertyValue(variantId: string, propertyId: string, value: string) {
      const held = setHolding(ctx, variantId)
      const outcome = held?.set.setValue(held.variant, propertyId, value)
      return outcome ?? ({ kind: 'invalid' } satisfies VariantMutationResult)
    },

    addVariant: edit(addVariant),
    duplicateVariant: edit(duplicateVariant),
    removeVariant: edit(removeVariant),

    getVariantOptionAvailability: edit(getVariantOptionAvailability),
    switchInstanceVariant: edit(switchInstanceVariant)
  }
}
