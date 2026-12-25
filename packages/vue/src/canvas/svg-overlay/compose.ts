import type {
  LabelCache,
  OverlayLayerId,
  PageIndex,
  PlacedIssueMarker,
  RulerTheme
} from '@kalka/core/canvas'
import type { Color, Rect } from '@kalka/scene-graph/primitives'

import { agentWorkLayer, type AgentWorkMark } from '#vue/canvas/svg-overlay/layers/agent-work'
import { aiMarksLayer, type AIMarks } from '#vue/canvas/svg-overlay/layers/ai-marks'
import { autoLayoutHoverLayer } from '#vue/canvas/svg-overlay/layers/auto-layout-hover'
import { blurLayer } from '#vue/canvas/svg-overlay/layers/blur'
import { cornerRadiusLayer } from '#vue/canvas/svg-overlay/layers/corner-radius'
import { flashesLayer, type Flash } from '#vue/canvas/svg-overlay/layers/flashes'
import { gradientLayer } from '#vue/canvas/svg-overlay/layers/gradient'
import { guideRedlineLayer, guidesLayer } from '#vue/canvas/svg-overlay/layers/guides'
import {
  issueHighlightLayer,
  issueLayer,
  issueMarkersLayout
} from '#vue/canvas/svg-overlay/layers/issues'
import {
  componentLabelsLayer,
  frameTitlesLayer,
  sectionTitlesLayer
} from '#vue/canvas/svg-overlay/layers/labels'
import { layoutGridsLayer } from '#vue/canvas/svg-overlay/layers/layout-grids'
import { measurementsLayer } from '#vue/canvas/svg-overlay/layers/measurement'
import {
  codeFocusLayer,
  componentSetBordersLayer,
  layoutOutlinesLayer,
  slotOutlinesLayer
} from '#vue/canvas/svg-overlay/layers/outlines'
import { pixelGridLayer } from '#vue/canvas/svg-overlay/layers/pixel-grid'
import { presenceLayer } from '#vue/canvas/svg-overlay/layers/presence'
import { prototypeLayer } from '#vue/canvas/svg-overlay/layers/prototype'
import { rulersLayer } from '#vue/canvas/svg-overlay/layers/rulers'
import { screenArrowsLayer } from '#vue/canvas/svg-overlay/layers/screen-arrows'
import {
  dropTargetLayer,
  enteredContainerLayer,
  hoverLayer,
  insertIndicatorLayer,
  marqueeLayer,
  selectionLayer,
  snapGuidesLayer,
  type OverlayContext
} from '#vue/canvas/svg-overlay/layers/selection'
import { shapeBuilderLayer } from '#vue/canvas/svg-overlay/layers/shape-builder'
import { smartSelectionLayer } from '#vue/canvas/svg-overlay/layers/smart-selection'
import { variableWidthLayer } from '#vue/canvas/svg-overlay/layers/variable-width'
import { nodeEditLayer, penLayer, pencilLayer } from '#vue/canvas/svg-overlay/layers/vector-edit'
import {
  frameOutlinesLayer,
  hiddenLayerOutlinesLayer,
  maskOutlinesLayer
} from '#vue/canvas/svg-overlay/layers/view-outlines'
import { RULER_THICKNESS } from '#vue/canvas/svg-overlay/look'
import type { OverlayShape } from '#vue/canvas/svg-overlay/shapes'

/**
 * The overlays this backend draws; the Skia overlay canvas leaves them out. What is still Skia's:
 * the text caret (until text editing moves into the page), the live shape while editing a path,
 * AI activity marks and the profiler HUD.
 */
export const SVG_OVERLAY_LAYERS: ReadonlySet<OverlayLayerId> = new Set<OverlayLayerId>([
  'pixelGrid',
  'componentSetBorders',
  'codeFocus',
  'slotOutlines',
  'layoutOutlines',
  'hover',
  'issueHighlight',
  'selection',
  'enteredContainer',
  'dropTarget',
  'measurements',
  'flashes',
  'guideRedline',
  'guides',
  'marquee',
  'snapGuides',
  'layoutInsertIndicator',
  'autoLayoutHover',
  'nodeEdit',
  // The DOM scene redraws the path being edited from its live vertices.
  'nodeEditShape',
  // Text being edited is the page's own, caret and selection included.
  'textEdit',
  'pen',
  'issueMarkers',
  'presence',
  'frameTitles',
  'sectionTitles',
  'componentLabels',
  'rulers'
])

/** Everything a frame of the overlay depends on beyond the shared overlay context. */
export interface ComposeInput extends OverlayContext {
  /** The view the layers are drawn from when it is not the pane's, as while a drag carries them. */
  layersView?: OverlayContext['view']
  pageId: string
  viewportSize: { width: number; height: number }
  dpr: number
  pageColor: Color
  labels: LabelCache
  /** The page's frames with layout grids. */
  gridFrames: PageIndex<Set<string>>
  showRulers: boolean
  rulerTheme?: RulerTheme | null
  /** UI floating over the canvas that edge-pinned markers keep clear of. */
  obstacles: readonly Rect[]
  flashes: readonly Flash[]
  /** Layers an agent works on or just finished. */
  aiMarks: AIMarks
  /** Layers agents are building and have not let go of yet. */
  agentWork?: readonly AgentWorkMark[]
  /** Motion is reduced: loaders hold still. */
  still?: boolean
  now: number
}

export interface ComposedOverlay {
  shapes: OverlayShape[]
  /** The issue markers as drawn, which pointer hit testing must use. */
  issueMarkers: PlacedIssueMarker[]
}

/** Distances are asked for, and no text or path is being edited under them. */
function measuring({ overlays }: OverlayContext): boolean {
  const { measurementMode = 'off', editingTextId, nodeEditState, penState } = overlays
  return measurementMode !== 'off' && !(editingTextId || nodeEditState || penState)
}

/** Every SVG overlay for a frame, bottom to top, in the order the Skia passes draw them. */
export function composeOverlay(input: ComposeInput): ComposedOverlay {
  const rulers = input.showRulers ? rulersLayer({ ...input, theme: input.rulerTheme }) : []
  if (input.overlays.playing) return { shapes: rulers, issueMarkers: [] }
  const isMeasuring = measuring(input)
  /** For what follows the layers rather than the page. */
  const onLayers = input.layersView ? { ...input, view: input.layersView } : input
  const hovered =
    isMeasuring || input.overlays.hoveredNodeId === input.overlays.nodeEditState?.nodeId
      ? null
      : input.overlays.hoveredNodeId
  const inset = input.showRulers ? RULER_THICKNESS : 0
  const issueMarkers = issueMarkersLayout(
    onLayers,
    { pageId: input.pageId, ...input.viewportSize },
    input.obstacles,
    { top: inset, left: inset }
  )
  const shapes = [
    // Labels, under the editing overlays.
    ...frameTitlesLayer(onLayers),
    ...sectionTitlesLayer(onLayers),
    ...componentLabelsLayer(onLayers),
    // Grids come before the outlines below, which must stay visible across them.
    ...(input.overlays.showLayoutGrids === false
      ? []
      : layoutGridsLayer(onLayers, input.pageId, input.gridFrames)),
    ...screenArrowsLayer(onLayers, input.pageId),
    ...pixelGridLayer(input, { ...input.viewportSize, dpr: input.dpr, pageColor: input.pageColor }),
    ...frameOutlinesLayer(onLayers, input.pageId),
    ...maskOutlinesLayer(onLayers, input.pageId),
    ...hiddenLayerOutlinesLayer(onLayers, input.pageId),
    ...componentSetBordersLayer(onLayers, input.labels),
    ...codeFocusLayer(onLayers),
    ...(isMeasuring ? [] : slotOutlinesLayer(onLayers, hovered)),
    ...(isMeasuring ? [] : layoutOutlinesLayer(onLayers, hovered)),
    ...hoverLayer(onLayers, hovered),
    ...issueHighlightLayer(onLayers),
    ...enteredContainerLayer(onLayers),
    ...dropTargetLayer(onLayers),
    ...selectionLayer(onLayers),
    ...(isMeasuring ? [] : cornerRadiusLayer(onLayers)),
    ...(isMeasuring ? measurementsLayer(onLayers) : []),
    // Gesture feedback.
    ...agentWorkLayer(onLayers, input.agentWork ?? [], { now: input.now, still: input.still }),
    ...aiMarksLayer(onLayers, input.aiMarks, input.now),
    ...flashesLayer(onLayers, input.flashes, input.now),
    ...guideRedlineLayer(input),
    ...guidesLayer(input, { pageId: input.pageId, ...input.viewportSize }),
    ...snapGuidesLayer(input),
    ...marqueeLayer(input),
    ...insertIndicatorLayer(input),
    ...(isMeasuring ? [] : autoLayoutHoverLayer(onLayers)),
    ...(isMeasuring ? [] : smartSelectionLayer(onLayers)),
    ...gradientLayer(onLayers),
    ...blurLayer(onLayers),
    ...prototypeLayer(onLayers, input.pageId),
    // On top.
    ...nodeEditLayer(input),
    ...penLayer(input),
    ...pencilLayer(input),
    ...shapeBuilderLayer(input),
    ...variableWidthLayer(input),
    ...issueLayer(onLayers, issueMarkers, input.overlays.designIssues?.hoveredMarkerKey),
    ...presenceLayer(input),
    ...rulers
  ]
  return { shapes, issueMarkers }
}
