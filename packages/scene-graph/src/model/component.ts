import type { InstanceOverrideState } from '../instance-overrides'
import type { LibraryAssetSource } from './library'

export type ComponentPropertyType = 'VARIANT' | 'TEXT' | 'BOOLEAN' | 'INSTANCE_SWAP' | 'SLOT'

/** What a property can act on. With `SLOT_CONTENT`, the layer is a slot and it is what it holds. */
export type ComponentPropertyReferenceField = 'VISIBLE' | 'TEXT' | 'INSTANCE_SWAP' | 'SLOT_CONTENT'

/** What a property of the component around a layer sets on the layer. */
export interface ComponentPropertyReference {
  field: ComponentPropertyReferenceField
  propertyId: string
}

/**
 * Advice to whoever fills a slot: like Figma, Kalka points out what goes against it and lets it be.
 */
export interface SlotSettings
  extends
    Partial<Record<'minChildren' | 'maxChildren', number>>,
    Record<'allowPreferredValuesOnly' | 'displayEmptyByDefault', boolean> {
  /** Whether a layer put in the slot is stretched across it. */
  stretchChildOnInsert: boolean
}

/**
 * A property that a component offers to its instances. For a `SLOT`, an instance that has any value
 * at all has content of its own, which updates of the component leave alone.
 */
export interface ComponentPropertyDefinition {
  id: string
  type: ComponentPropertyType
  name: string
  description?: string
  defaultValue: string
  /** The values a variant property has, in the order of the panel. */
  variantOptions?: string[]
  /** The components proposed first for an instance swap or a slot. */
  preferredValues?: string[]
  slotSettings?: SlotSettings
}

/** The value a variant has for one of its set's properties, as `.fig` files tell it. */
export interface VariantPropSpec {
  propDefId: string
  value: string
}

/** A documentation link on a component. */
export interface SymbolLink {
  uri: string
  displayName?: string
  displayText?: string
}

/** The keys a published asset and its copies are found again by, null for what isn't published. */
type PublicationKeys = {
  [
    Field in
      | 'publishId'
      | 'publishedVersion'
      | 'componentKey'
      | 'sourceLibraryKey'
      | 'sharedSymbolVersion'
      | 'overrideKey'
  ]: string | null
}

/** The fields of components, their instances and the layers in them. */
export interface ComponentFields extends PublicationKeys {
  componentPropertyDefinitions: ComponentPropertyDefinition[]
  componentPropertyReferences: ComponentPropertyReference[]
  /** An instance's own values, by the id of the property. */
  componentPropertyAssignments: Record<string, string>
  /** A variant's values, by the name of the property. */
  componentPropertyValues: Record<string, string>
  variantPropSpecs: VariantPropSpec[]
  symbolDescription: string
  symbolLinks: SymbolLink[]

  isPublishable: boolean
  isSymbolPublishable: boolean
  librarySource: LibraryAssetSource | null

  /** The component an instance is one of; on a layer in it, the layer that it copies. */
  componentId: string | null
  instanceOverrides: InstanceOverrideState
  /** How much larger than in its component this copy of the layer is. */
  componentScale: number
  /**
   * Whether an instance placed in a component lets the instances of that component set its
   * properties, as "Expose properties" does in Figma.
   */
  isExposedInstance: boolean
}
