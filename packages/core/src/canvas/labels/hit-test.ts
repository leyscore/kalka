import type { Font } from 'canvaskit-wasm'
import { sum } from 'es-toolkit/math'

import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import type { Size, Vector } from '@kalka/scene-graph/primitives'

import type { RotationPreview } from '#core/geometry'

import { LabelCache, type LabelledLayer, type LabelViewport } from './cache'
import {
  labelLayout,
  labelsShownAt,
  labelViewport,
  type LabelKind,
  type LabelLayout
} from './layout'
import { frameLabelPlacement, labelLocalPoint, labelTransform } from './transform'

export interface LabelHitOptions {
  preview?: RotationPreview | null
  /** Only looks at the layers in view. */
  viewport?: LabelViewport
  /** The size a label's text is drawn at; null when it is not drawn. */
  measure?: (node: SceneNode, layout: LabelLayout) => Size | null
}

type Measure = NonNullable<LabelHitOptions['measure']>

function measureWith(font: Font): Measure {
  return ({ name }, { fontSize }) => {
    const advances = font.getGlyphWidths(font.getGlyphIDs(name))
    return { width: sum([...advances]), height: fontSize }
  }
}

/** The labels of a page as they are now, without following its later edits. */
function readLabels(graph: SceneGraph, pageId: string): LabelCache {
  const labels = new LabelCache()
  labels.update(graph, pageId)
  labels.dispose()
  return labels
}

/** Whether `point`, on the page, is on the label a layer shows. */
function isOnLabel(
  kind: LabelKind,
  graph: SceneGraph,
  node: SceneNode,
  { nested }: LabelledLayer,
  point: Vector,
  zoom: number,
  measure: Measure,
  preview: LabelHitOptions['preview']
): boolean {
  const { width, ...place } =
    kind === 'frame'
      ? frameLabelPlacement(node, graph, preview)
      : { ...labelTransform(node, graph, preview), width: node.width }
  const at = labelLocalPoint(place, zoom, point)
  const fits = { screenWidth: width * zoom, inside: nested }
  const room = labelLayout(kind, fits)
  // Measuring text is slow, and most labels are nowhere near.
  if (!at || !room || at.x < 0 || at.x > width * zoom || at.y < room.bounds.y) return false
  const text = measure(node, room)
  const box = text && labelLayout(kind, { ...fits, text })?.bounds
  if (!box) return false
  return at.x >= box.x && at.x <= box.x + box.width && at.y <= box.y + box.height
}

/**
 * Finds the topmost layer whose label of `kind` is under a point on the page. Labels are measured
 * by `options.measure`, as an overlay does with its own text, or else with `font`.
 */
function hitTestLabels(kind: LabelKind) {
  return (
    graph: SceneGraph,
    x: number,
    y: number,
    zoom: number,
    pageId: string,
    font: Font | null,
    labels = readLabels(graph, pageId),
    { measure = font ? measureWith(font) : undefined, preview, viewport }: LabelHitOptions = {}
  ): SceneNode | null => {
    // A name that is not drawn is not a target.
    if (!measure || !labelsShownAt(kind, zoom)) return null
    const view = viewport && labelViewport(viewport, zoom)
    for (const layer of labels.layers(kind, graph, view, preview).toReversed()) {
      const node = graph.getNode(layer.nodeId)
      // The name of a locked frame lets clicks through, as the frame does.
      if (!node?.visible || (kind === 'frame' && node.locked)) continue
      if (isOnLabel(kind, graph, node, layer, { x, y }, zoom, measure, preview)) return node
    }
    return null
  }
}

export const hitTestSectionTitle = hitTestLabels('section')

export const hitTestComponentLabel = hitTestLabels('component')

/**
 * Frames with a name above them are picked by that name, whether selected or not. It is the only
 * way to click one that the canvas takes for a background.
 */
export const hitTestFrameTitle = hitTestLabels('frame')
