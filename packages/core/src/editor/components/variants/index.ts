import { buildVariantName, parseVariantName } from '@kalka/scene-graph/variant-name'

import type { EditorContext } from '#core/editor/types'

import { addVariant, duplicateVariant, removeVariant } from './add'
import {
  addPropertyDefinition,
  removePropertyDefinition,
  renamePropertyDefinition,
  reorderPropertyDefinitions
} from './definitions'
import {
  collectVariantOptions,
  findVariantByValues,
  getComponentSet,
  getComponentSetVariantConflicts,
  getDefaultVariantForComponentSet,
  getVariantOptions,
  validateComponentSet
} from './model'
import { getVariantOptionAvailability, switchInstanceVariant } from './switch'
import {
  addVariantValue,
  removeVariantValue,
  renameVariantValue,
  reorderVariantValues,
  setVariantPropertyValue
} from './values'

export type {
  VariantConflict,
  VariantMutationResult,
  VariantOptionAvailability,
  VariantTransitionResult,
  VariantValidationIssue
} from './model'

/**
 * Variant authoring on component sets: their properties (in `definitions`), the values of each
 * (in `values`), their variants (in `add`), and which one an instance shows (in `switch`). Each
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

  return {
    parseVariantName,
    buildVariantName,

    getComponentSetPropertyDefs: (setId: string) =>
      getComponentSet(ctx.graph, setId)?.componentPropertyDefinitions ?? [],
    collectVariantOptions: ask(collectVariantOptions),
    getVariantOptions: ask(getVariantOptions),
    findVariantByValues: ask(findVariantByValues),
    getDefaultVariantForComponentSet: ask(getDefaultVariantForComponentSet),
    getComponentSetVariantConflicts: ask(getComponentSetVariantConflicts),
    validateComponentSet: ask(validateComponentSet),

    addPropertyDefinition: edit(addPropertyDefinition),
    removePropertyDefinition: edit(removePropertyDefinition),
    renamePropertyDefinition: edit(renamePropertyDefinition),
    reorderPropertyDefinitions: edit(reorderPropertyDefinitions),

    addVariantValue: edit(addVariantValue),
    removeVariantValue: edit(removeVariantValue),
    renameVariantValue: edit(renameVariantValue),
    reorderVariantValues: edit(reorderVariantValues),
    setVariantPropertyValue: edit(setVariantPropertyValue),

    addVariant: edit(addVariant),
    duplicateVariant: edit(duplicateVariant),
    removeVariant: edit(removeVariant),

    getVariantOptionAvailability: edit(getVariantOptionAvailability),
    switchInstanceVariant: edit(switchInstanceVariant)
  }
}
