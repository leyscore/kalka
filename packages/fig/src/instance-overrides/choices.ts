import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'

import type { InstanceAssignmentDiagnostic } from './occurrence/types'
import { symbolOverridesOf, type ComponentPropAssignment } from './types'

/** The record that decided something, and how deep in the read: a smaller rank is further out. */
export interface Decider {
  readonly id: string
  readonly rank: number
}

/** An instance being read, as the source of what it decides for the layers in it. */
export interface Owner extends Decider {
  mainComponentId: string | null
  /** Choices for instances that are gone, reported once the owner is read. */
  readonly unresolved: InstanceAssignmentDiagnostic[]
}

/**
 * Which component an instance inside its owner shows, or with what property values. It has to
 * reach that instance before the instance is read, and goes down the tree one step at a time.
 */
export interface Choice {
  readonly owner: Owner
  readonly path: readonly GUID[]
  /** How many steps of the path are behind it. */
  readonly taken: number
  readonly component?: GUID
  readonly assignments: readonly ComponentPropAssignment[]
  /** The components that others took the place of, where the choice last passed such an instance. */
  readonly passed?: { readonly replaced: readonly GUID[]; readonly taken: number }
}

/** Values an instance changes of a layer in it, set once that layer is read. */
export interface PropertyClaim {
  readonly path: readonly GUID[]
  readonly values: Record<string, unknown>
}

export function nextStep({ path, taken }: Choice): GUID | undefined {
  return path[taken]
}

export function takeStep(choice: Choice): Choice {
  return { ...choice, taken: choice.taken + 1 }
}

/** What a choice says to the layers below the steps behind it, wherever it was made. */
export function leftToDecide({ owner, path, taken, component, assignments }: Choice) {
  return { owner: owner.id, path: path.slice(taken), component, assignments }
}

/** What a record's overrides decide for the instances in it, apart from the values they claim. */
export function readOverrides(
  record: NodeChange,
  owner: Owner
): { choices: Choice[]; claims: PropertyClaim[] } {
  const choices: Choice[] = []
  const claims: PropertyClaim[] = []
  for (const override of symbolOverridesOf(record)) {
    const {
      guidPath,
      overriddenSymbolID: component,
      componentPropAssignments: assignments = [],
      ...values
    } = override
    const path = guidPath?.guids ?? []
    if (path.length === 0) continue
    if (component || assignments.length > 0)
      choices.push({ owner, path, taken: 0, component, assignments })
    if (Object.keys(values).length > 0) claims.push({ path, values })
  }
  return { choices, claims }
}
