import { minBy } from 'es-toolkit/array'

import type { SceneGraph } from '@kalka/scene-graph'
import { guideOwnersOnPage, type CanvasGuide } from '@kalka/scene-graph/guides'
import type { Vector } from '@kalka/scene-graph/primitives'

import { distanceToGuideSegment, getGuideScreenSegment, type GuideViewport } from './geometry'
import type { GuideSelection } from './types'

export interface GuideHit extends GuideSelection, Pick<CanvasGuide, 'axis' | 'position'> {
  /** How far the point was from the guide, in screen pixels. */
  distance: number
}

const REACH = 5

/** The guide of a page nearest to a point on screen, if one is close enough to grab. */
export function hitTestGuides(
  graph: SceneGraph,
  view: GuideViewport & { pageId: string },
  { x, y }: Vector
): GuideHit | null {
  const { pageId } = view
  if (!graph.hasNode(pageId)) return null
  const near = guideOwnersOnPage(graph, pageId).flatMap((owner) =>
    owner.guides.flatMap((guide): GuideHit[] => {
      const line = getGuideScreenSegment(graph, owner, guide, view)
      const distance = distanceToGuideSegment(x, y, line)
      if (!(distance <= REACH)) return []
      const { id: guideId, axis, position } = guide
      return [{ ownerId: owner.id, guideId, axis, position, distance }]
    })
  )
  return minBy(near, ({ distance }) => distance) ?? null
}
