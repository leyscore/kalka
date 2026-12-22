import type { GUID, NodeChange } from '@kalka/kiwi/fig/codec'
import type { Vector } from '@kalka/scene-graph'

import type { BoundPropertyClaim } from '../bindings/properties'
import type { ComponentPropAssignment } from '../types'

/** Values an instance set on a layer in it, or on itself. */
export interface InstancePropertyClaim {
  path: readonly GUID[]
  properties: Record<string, unknown>
  /** The record that says so, which stays the same where another instance shows the first. */
  declaredBy: string
}

/** A layer as it shows in one place. A record used in several instances is one in each. */
export interface InstanceOccurrence {
  readonly sourceId: string
  readonly overrideKey: GUID | undefined
  /** The record with everything the instances around it change. */
  properties: NodeChange
  children: InstanceOccurrence[]

  /** The component an instance shows; null for any other layer. */
  mainComponentId: string | null
  mainComponentOverrideKey?: GUID
  /** The component it was saved with, which overrides may name after a swap. */
  sourceComponentId?: GUID
  sourceComponentOverrideKey?: GUID

  propertyClaims: InstancePropertyClaim[]
  bindingClaims: BoundPropertyClaim[]

  /** Whether the layer was named, and does not only show its component's name. */
  hasOwnName: boolean
  /** The name an instance of it takes. */
  defaultInstanceName?: string

  /** The size Figma saved for it in the instance it is in. */
  derivedSize?: Vector
  /** The scales of the instances it is in, multiplied, for lengths that variables give. */
  layoutScale?: number
  /** What the variable bound to each field is multiplied by. */
  variableBindingScales?: Record<string, number>

  /**
   * The frame a slot's layers come from, when an instance filled it. The component has no layers
   * that match them.
   */
  slotContentId?: string
}

export interface InstancePathDiagnostic {
  /** The record that names a layer by a path. */
  ownerId: string
  path: readonly GUID[]
  mainComponentId?: string | null
  reason: 'missing-target' | 'ambiguous-target'
}

export interface InstanceAssignmentDiagnostic extends InstancePathDiagnostic {
  assignments: readonly ComponentPropAssignment[]
}

export interface MissingComponentDiagnostic {
  componentId: string
  /** The instance that shows it. */
  ownerId: string
}

export interface MissingSlotContentDiagnostic {
  slotContentId: string
  /** The frame it was to fill, by its record in the component. */
  slotId: string
}

export interface CyclicComponentDiagnostic {
  instanceId: string
}

/**
 * How to read instances of a file that is not whole. Files keep overrides of layers deleted
 * since, so a caller that gives a function for a kind of trouble gets told, and the read goes on
 * without; otherwise the trouble is an error.
 */
export interface InterpretInstanceOptions {
  /** Whether to take the sizes, outlines and text layouts Figma saved. Nothing is laid out here. */
  derivedBounds?: boolean
  /** Told of values for a layer that is not there. */
  onUnresolvedProperty?: (diagnostic: InstancePathDiagnostic) => void
  /** Told of a swap or property values for an instance that is not there. */
  onUnresolvedAssignment?: (diagnostic: InstanceAssignmentDiagnostic) => void
  /** Told of an instance of a deleted component, which keeps its reference and shows nothing. */
  onMissingComponent?: (diagnostic: MissingComponentDiagnostic) => void
  /** Told of a slot filled with a frame that is gone, which shows its component's content. */
  onMissingSlotContent?: (diagnostic: MissingSlotContentDiagnostic) => void
  /** Told of an instance left out, as showing it would show its own component without end. */
  onCyclicComponent?: (diagnostic: CyclicComponentDiagnostic) => void
  /** Called for each layer read, to tell a long read from one that hangs. */
  onProgress?: () => void
}
