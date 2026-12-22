import type { InstanceOverrideState } from '../instance-overrides'
import type { LibraryAssetSource } from './library'

export type ComponentPropertyType = 'VARIANT' | 'TEXT' | 'BOOLEAN' | 'INSTANCE_SWAP' | 'SLOT'

/** `SLOT_CONTENT` marks a frame whose children are the slot's content. */
export type ComponentPropertyReferenceField = 'VISIBLE' | 'TEXT' | 'INSTANCE_SWAP' | 'SLOT_CONTENT'

/** What a property of the component around a layer sets on the layer. */
export interface ComponentPropertyReference {
  field: ComponentPropertyReferenceField
  propertyId: string
}

/** Guidance for a slot property; Figma reports a breach but still accepts the content. */
export interface SlotSettings
  extends
    Partial<Record<'minChildren' | 'maxChildren', number>>,
    Record<'allowPreferredValuesOnly' | 'displayEmptyByDefault', boolean> {
  /** Content added to the slot fills its counter axis. */
  stretchChildOnInsert: boolean
}

/**
 * For a `SLOT` property, an instance assignment (whatever its value) means the instance owns
 * that slot's content: the slot frame's children in the instance, which component sync keeps.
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
  /** Explicit coordinate scale relative to the containing component definition. */
  componentScale: number
  /**
   * On an instance inside a component: its properties show on instances of that component,
   * as Figma's `isExposedInstance`.
   */
  isExposedInstance: boolean
}
