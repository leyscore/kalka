export {
  assertNodeEditable,
  getNodeEditCapability,
  ReadOnlyLibraryDefinitionError
} from './capabilities'
export type { NodeEditCapability } from './capabilities'
export { DEFAULT_SNAPPING_PREFERENCES } from './preferences'
export type { SnappingPreferences } from './preferences'
export { createDefaultEditorSharedState } from './state/shared'
export {
  copyEditorViewState,
  createDefaultEditorViewState,
  pickEditorViewState
} from './state/view'
export { createDefaultEditorState, createEditor } from './create'
export { keepCodeInStep } from './history/written/code'
export { fitViewport } from './viewport'
export { executeAtomicTool } from './history/atomic-tool'
export type { MoveOriginal } from './history/gestures'
export { isEmptyDocumentChange, type DocumentChange } from './history/document-change'
export type { PageSnapshot } from './history/snapshot'
export { previewDrawing } from './history/written/drawing/preview'
export { drawingHolding } from './page-elements/drawings'
export { graphFromDocumentChange, graphFromPageSnapshot } from './history/snapshot-graph'
export type { ClipboardPayload, ClipboardSnapshot, CopyOptions } from './clipboard/copy'
export type { PreparedVideo } from './clipboard/assets'
export { pastedPropertyChanges } from './clipboard/paste/properties'
export { defaultPropertiesOf, type DefaultLayerProperties } from './shapes/default-properties'
export { resolvePasteTarget } from './clipboard/paste/target'
export { controlState } from './play/controls'
export { playIslandRoots } from './play/islands'
export { resolvePlayState, type InstanceState } from './play/states'
export {
  applyPersona,
  darkModes,
  PERSONA_PHONE,
  personaAvailable,
  personaVariables,
  PLAY_PERSONAS,
  type PlayPersona
} from './play/persona'
export {
  applySampleFill,
  classifySampleText,
  dataTarget,
  matchDataColumns,
  MAX_DATA_ROWS,
  parseDataTable,
  planSampleFill,
  type DataField,
  type DataTable,
  type DataTarget,
  type SampleFillOptions,
  type SampleFillPlan,
  type SampleKind,
  type SampleScenario
} from './sample-data'
export type { PlayState } from './play/actions'
export * from './play/prototype'
export type { PrototypeLinkDrag } from './play/connections'
export type { Editor } from './create'
export type { VariableTokenFields } from './variables'
export {
  DEFAULT_TWEAK_NAMES,
  HEADING_FONT_SIZE,
  planTweaks,
  tweakCSSValues,
  type PlannedTweak,
  type TweakCreation,
  type TweakNames
} from './tweaks'
export type { TokenImportResult } from '#core/io/formats/design-tokens'
export { reapplyInstanceComponentProperties } from './components/properties'
export { INSTANCE_OVERRIDE_GROUPS, type InstanceOverrideGroup } from './components/overrides'
export {
  componentPlaygroundProperties,
  createComponentPlayground,
  type ComponentPlayground,
  type PlaygroundValues
} from './components/playground'
export { SELECT_SAME_KINDS, type SelectSameKind } from './selection/matching'
export {
  canTidyUp,
  smartGapPositions,
  smartGaps,
  smartReorder,
  smartSelectionOf,
  smartSlotAt,
  type SmartGap,
  type SmartGrid
} from './alignment/smart-selection'
export { createGuideActions } from './guides'
export { createTextActions } from './text'
export {
  steppedFontSize,
  steppedFontWeight,
  steppedLetterSpacing,
  steppedLineHeight,
  type TextStep
} from './text/format-steps'
export { opacityFromBuffer } from './nodes'
export { layerTypeOptions, type LayerType } from './structure/layer-type'
export type { NodePreview } from './node-preview'
export type { ScaleSession } from './structure/scale'
export type {
  ShapeBuilderMode,
  ShapeBuilderPreview,
  ShapeBuilderSession
} from './structure/shape-builder'
export { EDITOR_TOOLS, TOOL_SHORTCUTS } from './tool-registry'
export type { RenameSelectionOptions, RenameSelectionPreview } from './structure/rename'
export {
  DEFAULT_FIND_OPTIONS,
  FIND_LAYER_KINDS,
  findInPages,
  findLayerKind,
  findRanges,
  replacedText,
  type FindLayerKind,
  type FindMatch,
  type FindOptions
} from './find'
export type { EditorToolDef } from './tool-registry'
export type {
  VariantConflict,
  VariantMutationResult,
  VariantValidationIssue
} from './components/variants'
export type {
  ClipboardImageResolution,
  EditorContext,
  EditorEventName,
  EditorEvents,
  EditorOptions,
  EditorState,
  EditorSharedState,
  CarriedLayers,
  EditorViewState,
  ExternalTextEditor,
  FigmaClipboardImageResolver,
  ShapeBuilderOverlay,
  WidthEditOverlay,
  WidthHandle,
  TextCaretControl,
  Tool
} from './types'
export type { SelectedField } from './page-elements/actions'
export { TYPED_INPUTS } from './page-elements/fields'
export type { PageField, PageFieldEdit, PageFieldOption } from './page-elements/fields'
export { canMoveColumn } from './page-elements/table/columns'
export { columnCells } from './page-elements/table/grid'
export { canMoveRow } from './page-elements/table/rows'
export type { PageTableEdit } from './page-elements/table/edit'
export type { SelectedTable } from './page-elements/table/place'
