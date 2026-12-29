export type {
  Editor,
  EditorState,
  EditorOptions,
  EditorEvents,
  EditorEventName,
  Tool,
  EditorToolDef
} from '@kalka/core/editor'
export { createEditor, EDITOR_TOOLS, TOOL_SHORTCUTS } from '@kalka/core/editor'

/** Gives an editor to the components below, and gets it back in them. */
export { provideEditor, useEditor, EDITOR_KEY } from '#vue/editor/context'

/** The canvas: its engine, the layers drawn as DOM, and what the pointer does on them. */
export {
  createOffscreenCanvasKit,
  loadCanvasKit,
  useOffscreenCanvasKit,
  useViewportSize,
  withCanvasKit,
  type OffscreenCanvasKit
} from '#vue/canvas/offscreen'
export { useDomScene } from '#vue/canvas/dom-scene/use'
export { domSceneVectorElement } from '#vue/canvas/dom-scene/vectors'
export type { UseDomSceneOptions } from '#vue/canvas/dom-scene/use'
export type {
  DisplayListSource,
  ParkedThumbnails,
  ThumbnailCache
} from '#vue/canvas/dom-scene/thumbnails'
export type { ArtboardOverview } from '#vue/canvas/dom-scene/overview'
export { DomSceneProjector } from '#vue/canvas/dom-scene/projector'
export { readClipFrames } from '#vue/canvas/dom-scene/clips'
export { drawnFaces } from '#vue/canvas/dom-scene/drawn-faces'
export { rasterDocument, type RasterDocument } from '#vue/canvas/dom-scene/raster'
export { useStatePreview, type PreviewedState } from '#vue/canvas/dom-scene/state-preview'
export type { DomScenePreview } from '#vue/canvas/dom-scene/ghosts'
export { MAX_REVEALED_LAYERS, planReveal, revealEnd } from '#vue/canvas/dom-scene/reveal/plan'
export type { AgentEdit, RevealStep } from '#vue/canvas/dom-scene/reveal/plan'
export { SVG_OVERLAY_LAYERS, useSVGOverlay } from '#vue/canvas/svg-overlay/use'
export type { AgentWorkMark } from '#vue/canvas/svg-overlay/layers/agent-work'
export { useCanvasInput } from '#vue/canvas/useCanvasInput'
export { deletePickedWidthPoint } from '#vue/canvas/variable-width/input'
export {
  autoLayoutValueAnchor,
  type AutoLayoutValueField
} from '#vue/shared/input/auto-layout-hover'
export { useCanvasIssueMarkers } from '#vue/canvas/issues/use'
export type { CanvasIssueMarkerOptions } from '#vue/canvas/issues/use'
export type { ArrowLabelEdit } from '#vue/canvas/screen-arrows/input'
export type { CanvasLabelEdit, CanvasLabelKind } from '#vue/canvas/labels/edit'
export { useCanvasVirtualReference } from '#vue/canvas/overlays/useCanvasVirtualReference'
export {
  useCanvasDrop,
  extractImageFilesFromClipboard,
  filterCanvasFiles,
  LIBRARY_ASSET_MIME
} from '#vue/canvas/drop/use'
export type { CanvasDropOptions } from '#vue/canvas/drop/use'
export { isVideoFile, placeCanvasFiles, readVideoFile, videoFrame } from '#vue/canvas/drop/video'

/** What is selected and what the document holds, kept up to date, and panels that rest. */
export { useNodeProps, MIXED } from '#vue/controls/node-props/use'
export type { MixedValue } from '#vue/controls/node-props/use'
export { useSceneComputed } from '#vue/internal/scene-computed/use'
export { useSelectionState } from '#vue/editor/selection-state/use'
export { createSelectedNodeState } from '#vue/editor/selection-state/nodes'
export { useUpdatesAfterPaint } from '#vue/lifecycle/hold/after-paint'
export type { UpdatesAfterPaintOptions } from '#vue/lifecycle/hold/after-paint'
export { provideUpdateHold } from '#vue/lifecycle/hold/context'
export type { UpdateHold } from '#vue/lifecycle/hold/context'
export { createHeldScopePlugin } from '#vue/lifecycle/hold/plugin'
export { provideRetainedActivity, useRetainedActivity } from '#vue/lifecycle/retention/context'
export { createRetainedScopePlugin } from '#vue/lifecycle/retention/plugin'
export { useRetainedPopup } from '#vue/lifecycle/retention/popup'
export type { SelectedNodeState } from '#vue/editor/selection-state/nodes'
export { useEditorEvent } from '#vue/editor/events/use'
export { useSelectionCapabilities } from '#vue/editor/selection-capabilities/use'

/** The command palette, and the search in it. */
export { CommandPaletteRoot, useCommandPalette } from '#vue/primitives/CommandPalette'
export type {
  CommandPaletteGroup,
  CommandPaletteItem,
  CommandPaletteShortcut,
  CommandPaletteLabels,
  CommandPaletteUI,
  UseCommandPaletteOptions
} from '#vue/primitives/CommandPalette'

export { useEditorCommands } from '#vue/editor/commands/use'
export { EDITOR_COMMAND_METADATA, editorCommandMetadata } from '#vue/editor/commands/metadata'
export { formatShortcut, shortcutPlatform } from '#vue/editor/commands/shortcut'
export type { EditorCommandMetadata } from '#vue/editor/commands/types'
export type { ShortcutPlatform } from '#vue/editor/commands/shortcut'
export type { EditorCommand, EditorCommandId } from '#vue/editor/commands/use'
export { usePageTable } from '#vue/editor/page-elements/table-actions'
export type { PageTableAction } from '#vue/editor/page-elements/table-actions'
export { useMenuModel } from '#vue/editor/menu-model/use'
export type { MenuActionNode, MenuEntry, MenuSeparatorNode } from '#vue/editor/menu-model/use'

/** What a window around the canvas needs: menus, renaming, dragging in lists, fonts. */
export { useViewportKind } from '#vue/editor/viewport-kind/use'
export { useLayerDrag } from '#vue/primitives/LayerTree/useLayerDrag'
export { useFlatReorderDrag } from '#vue/shared/drag/useFlatReorderDrag'
export type {
  FlatReorderAxis,
  FlatReorderInstruction,
  FlatReorderItem,
  UseFlatReorderDragOptions
} from '#vue/shared/drag/useFlatReorderDrag'
export { useInlineRename } from '#vue/editor/inline-rename/use'
export {
  getToolbarToolSelection,
  isToolbarToolActive,
  useToolbarState
} from '#vue/primitives/Toolbar/useToolbarState'
export { useNodeFontStatus } from '#vue/shared/font-status/use'
export { fuzzyFilter, fuzzySearch } from '#vue/shared/search/fuzzy'
export { usePropScrub } from '#vue/controls/prop-scrub/use'
export { toolCursor } from '#vue/editor/tool-cursor'
export {
  acpPermissionOptionTestId,
  testId,
  testIdSelector,
  toolbarFlyoutItemTestId,
  toolbarFlyoutTestId,
  toolbarToolTestId,
  variablesAddTestId
} from '#vue/testing/test-id'
export { vTestId } from '#vue/testing/v-test-id'
export type { TestId } from '#vue/testing/test-id'

/** The property panels, one composable for each. */
export { usePosition } from '#vue/controls/position/use'
export { useLayout } from '#vue/controls/layout/use'
export type { LayoutAxis, SizeLimitProp } from '#vue/controls/layout/sizing'
export { useAppearance } from '#vue/controls/appearance/use'
export { useHoverPreview } from '#vue/controls/node-preview/hover'
export { useMask } from '#vue/controls/mask/use'
export { useIcon } from '#vue/controls/icon/use'
export { useIconSearch } from '#vue/controls/icon/search'
export { useIconSet, type IconSetSwapResult } from '#vue/controls/icon/set'
export { useTypography } from '#vue/controls/typography/use'
export type { UseTypographyOptions } from '#vue/controls/typography/use'
export { useDocumentWorkspace } from '#vue/document/workspace/use'
export type {
  DocumentWorkspaceItem,
  DocumentWorkspaceSource,
  UseDocumentWorkspaceOptions
} from '#vue/document/workspace/use'
export {
  addExportSetting,
  changeExportSetting,
  removeExportSetting,
  type ExportSettingsEdit
} from '#vue/document/export/settings'
export { useExport } from '#vue/document/export/use'
export type { ExportFormatId, ExportFormatOption, ExportSetting } from '#vue/document/export/use'
export { useFillControls } from '#vue/controls/fill/use'
export { useColorVariableBinding } from '#vue/controls/color-variable-binding/use'
export { useNumberVariableBinding } from '#vue/controls/number-variable-binding/use'
export type { NumberBindingPath } from '#vue/controls/number-variable-binding/use'
export { useVariableBinding } from '#vue/controls/variable-binding/use'
export type {
  VariableBindingState,
  UseVariableBindingOptions
} from '#vue/controls/variable-binding/use'
export { useEffectsControls } from '#vue/controls/effects/use'
export { useSharedStyleBinding, useSharedStyles } from '#vue/controls/shared-style/use'
export { groupSharedStyles, type SharedStyleGroup } from '#vue/controls/shared-style/model'
export { useStrokeControls } from '#vue/controls/stroke/use'
export { SCALE_ANCHORS, useScaleToolControls, type ScaleAnchor } from '#vue/controls/scale/use'
export {
  brushChoice,
  useStrokeDrawControls,
  type StrokeBrushChoice,
  type StrokeBrushSetting
} from '#vue/controls/stroke/draw'
export { isStrokeCapValue } from '#vue/controls/stroke/geometry'
export { isEndPointCap } from '#vue/controls/stroke/end-caps'
export type { EndPointCap, EndPointSide } from '#vue/controls/stroke/end-caps'
export {
  applySolidFillColor,
  applySolidStrokeColor,
  applyStrokePaint,
  BUILT_IN_COLOR_FORMATS,
  fromPercent,
  takeTyped,
  toPercent,
  useColorModel
} from '#vue/controls/color-model'
export type {
  BuiltInColorFormat,
  ColorFieldFormat,
  ColorFieldOption,
  OkHCLControls,
  UseColorModelOptions
} from '#vue/controls/color-model'
export { useOkHCL } from '#vue/controls/okhcl/use'

/** Variables, pages and pickers. */
export { useVariables } from '#vue/variables/use'
export { usePageList } from '#vue/primitives/PageList/usePageList'
export {
  fillCategory,
  fillIsTransparent,
  fillSwatchBackground,
  useFill
} from '#vue/primitives/Fill'
export type { FillActions, FillCategory } from '#vue/primitives/Fill'
export { useGradientStops } from '#vue/primitives/GradientEditor/useGradientStops'
export { pressesGradientHandle } from '#vue/shared/input/gradient'
export { createWheelSteps } from '#vue/shared/input/wheel'
export { useFontPicker } from '#vue/primitives/FontPicker/useFontPicker'

/** Components without looks, and what the parts of each share. */
export { PlayIslands, PrototypePresenter } from '#vue/canvas'
export type { PresentTargets } from '#vue/canvas'
export { ColorInputRoot, ColorPickerRoot } from '#vue/primitives/ColorPicker'
export {
  ChannelSliderRoot,
  ChannelSliderThumb,
  ChannelSliderTrack
} from '#vue/primitives/ChannelSlider'
export type {
  ChannelSliderOrientation,
  ChannelSliderPartProps,
  ChannelSliderRootProps,
  ChannelSliderRootSlotProps,
  ChannelSliderThumbSlotProps
} from '#vue/primitives/ChannelSlider'
export { FillRoot, FillSwatch } from '#vue/primitives/Fill'
export type {
  FillRootSlotProps,
  FillRootSlots,
  FillSwatchProps,
  FillSwatchSlotProps,
  FillSwatchSlots
} from '#vue/primitives/Fill'
export { FontPickerRoot } from '#vue/primitives/FontPicker'
export type { FontFamilyOption, FontPickerUI } from '#vue/primitives/FontPicker'
export {
  GradientEditorRoot,
  GradientEditorBar,
  GradientEditorStop
} from '#vue/primitives/GradientEditor'
export type {
  GradientEditorStopActions,
  GradientEditorStopProps,
  GradientEditorStopSlotProps,
  GradientEditorStopSlots
} from '#vue/primitives/GradientEditor'
export {
  createLayerTreeIndex,
  layerSelectionForTarget,
  LayerTreeItem,
  LayerTreeRoot,
  patchLayerNode,
  useLayerTree,
  visibleLayerRows
} from '#vue/primitives/LayerTree'
export type {
  LayerDragInstruction,
  LayerNode,
  LayerRow,
  LayerSelectionMode,
  LayerTreeContext,
  LayerTreeVirtualizer
} from '#vue/primitives/LayerTree'
export { LayoutControlsRoot, useLayoutControlsContext } from '#vue/primitives/LayoutControls'
export type {
  LayoutControlsContext,
  LayoutControlsRootSlotProps,
  LayoutControlsRootSlots
} from '#vue/primitives/LayoutControls'
export { AppearanceControlsRoot } from '#vue/primitives/AppearanceControls'
export type {
  AppearanceControlsActions,
  AppearanceControlsRootSlotProps,
  AppearanceControlsRootSlots
} from '#vue/primitives/AppearanceControls'
export { ConstraintsControlRoot } from '#vue/primitives/ConstraintsControl'
export type {
  ConstraintsControlActions,
  ConstraintsControlRootSlotProps,
  ConstraintsControlRootSlots
} from '#vue/primitives/ConstraintsControl'
export {
  constraintPins,
  isConstraintEligible,
  toggleConstraintPin,
  useConstraints
} from '#vue/controls/constraints'
export type { ConstraintAxis, ConstraintEdge, ConstraintValue } from '#vue/controls/constraints'
export {
  compatibleComponentPropertyDefinitions,
  instanceSwapOptions,
  mergedComponentPropertyValue,
  useComponentProperties,
  useComponentPropertyAuthoring,
  useExposedInstances
} from '#vue/controls/component-props'
export type { ComponentBinding, ComponentBindingGroup } from '#vue/controls/component-props'
export {
  slotInstanceOptions,
  slotLimits,
  useSlotAuthoring,
  useSlotProperties
} from '#vue/controls/slots'
export { useVariantAuthoring } from '#vue/controls/variants'
export { useBehaviour } from '#vue/controls/behaviour'
export type {
  BehaviourBooleanControl,
  BehaviourControl,
  BehaviourNumberControl,
  BehaviourPartControl,
  BehaviourStatesControl,
  BehaviourTextControl,
  BehaviourValueControl
} from '#vue/controls/behaviour'
export type {
  ComponentPropertyControl,
  ComponentPropertyOption
} from '#vue/controls/component-props'
export type {
  SlotDefinitionControl,
  SlotInstanceOption,
  SlotLimit,
  SlotPropertyControl
} from '#vue/controls/slots'
export type { VariantDefinitionControl } from '#vue/controls/variants'
export type { CornerGeometryKey, CornerRadiusKey } from '#vue/controls/appearance/types'
export { isPageDivider, PageListRoot, PAGE_DIVIDER_PATTERN } from '#vue/primitives/PageList'
export { PositionControlsRoot } from '#vue/primitives/PositionControls'
export { useEditorPropertyList } from '#vue/controls/property-list'
export {
  PropertyListRoot,
  PropertyListItem,
  PropertyListAdd,
  PropertyListRemove,
  PropertyListVisibility,
  usePropertyList
} from '#vue/primitives/PropertyList'
export type {
  PropertyListActions,
  PropertyListContext,
  PropertyListIdentity,
  PropertyListItemActions,
  PropertyListItemFor,
  PropertyListItemMap,
  PropertyListItemSlotProps,
  PropertyListKey,
  PropertyListPartProps,
  PropertyListPatchFor,
  PropertyListRootProps,
  PropertyListRootSlotProps,
  PropertyListRootSlots
} from '#vue/primitives/PropertyList'
export { PropertyGridRoot } from '#vue/primitives/PropertyGrid'
export type {
  PropertyGridColumns,
  PropertyGridDistribution,
  PropertyGridRootProps,
  PropertyGridRootSlots
} from '#vue/primitives/PropertyGrid'

export {
  PropertySectionRoot,
  PropertySectionHeader,
  PropertySectionTitle,
  PropertySectionActions,
  PropertySectionContent,
  PropertySectionEmptyAction,
  usePropertySection
} from '#vue/primitives/PropertySection'
export type {
  PropertySectionActionAPI,
  PropertySectionContext,
  PropertySectionPartProps,
  PropertySectionRootProps,
  PropertySectionRootSlots,
  PropertySectionSlotProps,
  PropertySectionStateAttrs
} from '#vue/primitives/PropertySection'
export {
  SegmentedControlRoot,
  SegmentedControlItem,
  useSegmentedControl
} from '#vue/primitives/SegmentedControl'
export type {
  SegmentedControlContext,
  SegmentedControlItemProps,
  SegmentedControlItemSlotProps,
  SegmentedControlItemSlots,
  SegmentedControlMode,
  SegmentedControlOrientation,
  SegmentedControlRootProps,
  SegmentedControlRootSlots
} from '#vue/primitives/SegmentedControl'
export {
  BindableValueRoot,
  BindableValueTrigger,
  BindableValuePicker,
  useBindableValue,
  useOptionalBindableValue
} from '#vue/primitives/BindableValue'
export type {
  BindableValueActions,
  BindableValueContext,
  BindableValueRootProps,
  BindableValueRootSlots,
  BindableValueSlotProps,
  BindableValueStateAttrs,
  BindableValueTriggerProps
} from '#vue/primitives/BindableValue'
export {
  provideBindingProvider,
  useBindingProvider,
  useKalkaBindingProvider,
  useNumberBindingProvider,
  useColorBindingProvider
} from '#vue/controls/binding-provider'
export type {
  BindingMutationSource,
  BindingBatch,
  BindingProvider,
  BindingState,
  BindingTarget,
  BoundEditPolicy,
  KalkaBindingProviderOptions
} from '#vue/controls/binding-provider'
export {
  NumberFieldRoot,
  NumberFieldInput,
  NumberFieldValue,
  NumberFieldLeading,
  NumberFieldUnit,
  NumberFieldTrailing,
  NumberFieldMenu,
  useNumberField
} from '#vue/primitives/NumberField'
export type {
  NumberFieldActions,
  NumberFieldContext,
  NumberFieldEditPolicy,
  NumberFieldMutationSource,
  NumberFieldRootAttrs,
  NumberFieldRootEmits,
  NumberFieldRootProps,
  NumberFieldRootSlots,
  NumberFieldSlotProps,
  NumberFieldState,
  NumberFieldStateAttrs,
  NumberFieldValueSlots
} from '#vue/primitives/NumberField'
export {
  clampNumberValue,
  evaluateNumberExpression,
  normalizeDecimalComma,
  normalizeNumberValue,
  stepNumberValue
} from '#vue/controls/number-expression'
export type {
  NumberExpressionError,
  NumberExpressionOptions,
  NumberExpressionResult
} from '#vue/controls/number-expression'
export { TypographyControlsRoot } from '#vue/primitives/TypographyControls'
export { ToolbarRoot, ToolbarItem, useToolbar } from '#vue/primitives/Toolbar'
export type { ToolbarContext } from '#vue/primitives/Toolbar'

/** Reads a field from its events, without casts in templates. */
export { blurTarget, inputNumberValue, inputValue, selectTarget } from '#vue/shared/dom-events'

/** The words of the interface, in each language. */
export * from '#vue/i18n'
