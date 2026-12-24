import { mapValues, pick } from 'es-toolkit/object'

import type { SceneNode } from '@kalka/scene-graph'
import { intersectVisualBounds, type VisualBounds } from '@kalka/scene-graph/geometry'
import type { Rect } from '@kalka/scene-graph/primitives'

import type { OverlapCategory, OverlapScope, OverlapSeverity } from './params'
import { areaOf, isInside, visibleArea, type PlacedLayer } from './placement'

/** A layer at least this many times larger than the one it covers may be a backdrop. */
const BACKDROP_SIZE = 5
const BACKDROP_COVERAGE = 0.85
const FULL_COVERAGE = 0.98

const ROUNDED = ['x', 'y', 'width', 'height', 'rotation'] as const

const NOWHERE: VisualBounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 }

type SummaryField =
  | 'id'
  | 'name'
  | 'type'
  | 'parentId'
  | 'opacity'
  | 'visible'
  | 'locked'
  | (typeof ROUNDED)[number]

/** A layer as a finding shows it, its place and size in whole numbers. */
export type OverlapNodeSummary = Pick<SceneNode, SummaryField>

export type OverlapIntersection = Rect & { area: number }

/** What a finding says about the two layers. */
interface Verdict extends Record<'message' | 'suggestion', string> {
  severity: OverlapSeverity
  category: OverlapCategory
}

/** How much of the canvas a finding is about, and between which layers. */
interface Measures {
  nodeA: OverlapNodeSummary
  nodeB: OverlapNodeSummary
  intersection: OverlapIntersection
  /** Size of the problem in px², and its share of the area it is judged by. */
  area: number
  ratio: number
}

export type OverlapItem = Verdict & Measures

/** How a child sticks out of a parent that does not clip it, if it does. */
export function parentOverflow(child: PlacedLayer): OverlapItem | null {
  const { parent } = child
  if (!parent || parent.node.clipsContent) return null
  const own = visibleArea(child)
  const around = visibleArea(parent)
  if (own.area <= 0 || around.area <= 0) return null

  const shared = intersectVisualBounds(own.bounds, around.bounds) ?? NOWHERE
  const outside = own.area - areaOf(shared)
  if (outside <= 0) return null

  const isText = child.node.type === 'TEXT'
  return {
    category: 'parent-overflow',
    severity: overflowSeverity(outside / own.area),
    message: `${isText ? 'Text' : 'Node'} "${child.node.name}" extends ${Math.round(outside)}px outside parent "${parent.node.name}"`,
    suggestion: isText
      ? 'Set the parent to clip content or constrain text sizing (textAutoResize, maxLines).'
      : `Reposition inside "${parent.node.name}" or enable clip content on the parent.`,
    ...measured(child, parent, shared, outside, own.area)
  }
}

function overflowSeverity(share: number): OverlapSeverity {
  if (share > 0.25) return 'critical'
  return share > 0.05 ? 'major' : 'minor'
}

/** Pairs of layers that share canvas and are not one inside the other. */
export function overlappingPairs(layers: PlacedLayer[], scope: OverlapScope): OverlapItem[] {
  // Read from left to right, a layer can only touch the ones that start before it ends.
  const fromLeft = layers
    .filter((layer) => visibleArea(layer).area > 0)
    .sort((a, b) => visibleArea(a).bounds.minX - visibleArea(b).bounds.minX)

  return fromLeft.flatMap((first, index) => {
    const found: OverlapItem[] = []
    const end = visibleArea(first).bounds.maxX
    for (let next = index + 1; next < fromLeft.length; next++) {
      const second = fromLeft[next]
      if (visibleArea(second).bounds.minX > end) break
      const shared = intersectVisualBounds(visibleArea(first).bounds, visibleArea(second).bounds)
      if (!shared || isInside(first, second) || isInside(second, first)) continue
      if (inScope(first, second, scope)) found.push(overlap(first, second, shared))
    }
    return found
  })
}

function inScope(first: PlacedLayer, second: PlacedLayer, scope: OverlapScope): boolean {
  const siblings = first.parent === second.parent
  switch (scope) {
    case 'same-parent':
      return siblings
    case 'cross-parent':
      return !siblings
    case 'top-level':
      return siblings && first.parent === null
    case 'inside-parent':
      return siblings && first.parent !== null
    default:
      return true
  }
}

function overlap(first: PlacedLayer, second: PlacedLayer, shared: VisualBounds): OverlapItem {
  const [small, large] =
    visibleArea(first).area >= visibleArea(second).area ? [second, first] : [first, second]
  const smallArea = visibleArea(small).area
  const coverage = areaOf(shared) / smallArea
  const measures = measured(first, second, shared, areaOf(shared), smallArea)

  // A much larger sibling drawn over nearly all of a layer looks like a dialog or its backdrop.
  const isBackdrop =
    coverage > BACKDROP_COVERAGE &&
    visibleArea(large).area / Math.max(1, smallArea) >= BACKDROP_SIZE &&
    large.parent === small.parent &&
    large.order > small.order
  if (isBackdrop) {
    return {
      category: 'overlay',
      severity: coverage > FULL_COVERAGE ? 'info' : 'minor',
      message: `"${large.node.name}" appears to be an overlay covering "${small.node.name}"`,
      suggestion:
        'If intentional (modal/backdrop/dropdown), no action needed. Otherwise reposition or adjust z-order.',
      ...measures
    }
  }
  return {
    category: 'sibling-overlap',
    severity: coverageSeverity(coverage),
    message: `"${first.node.name}" overlaps "${second.node.name}"`,
    suggestion: 'Review stacking and spacing — this overlap is likely unintended.',
    ...measures
  }
}

function coverageSeverity(coverage: number): OverlapSeverity {
  if (coverage > 0.5) return 'major'
  return coverage > 0.08 ? 'minor' : 'info'
}

/** The numbers of a finding. `reference` is the area that `area` is a share of. */
function measured(
  first: PlacedLayer,
  second: PlacedLayer,
  shared: VisualBounds,
  area: number,
  reference: number
): Measures {
  return {
    area: Math.round(area),
    ratio: Math.round((area / Math.max(1, reference)) * 1000) / 1000,
    nodeA: summaryOf(first.node),
    nodeB: summaryOf(second.node),
    intersection: {
      x: shared.minX,
      y: shared.minY,
      width: shared.maxX - shared.minX,
      height: shared.maxY - shared.minY,
      area: Math.round(areaOf(shared))
    }
  }
}

function summaryOf(node: SceneNode): OverlapNodeSummary {
  return {
    ...pick(node, ['id', 'name', 'type', 'parentId', 'opacity', 'visible', 'locked']),
    ...mapValues(pick(node, [...ROUNDED]), Math.round)
  }
}
