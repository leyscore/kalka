// Reads instances from the records of a `.fig` file, and builds their layers.
export { interpretComponent, interpretInstance } from './interpret'
export type {
  InstanceOccurrence,
  InstancePathDiagnostic,
  InterpretInstanceOptions
} from './occurrence/types'
export { materializeInstance, type MaterializedInstance } from './materialize-instance'
export { mapInstanceSourceChildren, linkInstanceSourceChildren } from './source-children'
export { materializeComponentClosure } from './component-closure'
export {
  derivedSymbolDataOf,
  symbolDataOf,
  symbolOverridesOf,
  type ComponentPropAssignment,
  type ComponentPropDef,
  type ComponentPropRef,
  type ComponentPropValue,
  type DerivedSymbolOverride,
  type SymbolData,
  type SymbolOverride
} from './types'
