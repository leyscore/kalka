import { minBy } from 'es-toolkit/array'

import type { SceneGraph } from '@kalka/scene-graph'
import { guideOwnersOnPage, type CanvasGuide } from '@kalka/scene-graph/guides'

import { distanceToGuideSegment, getGuideScreenSegment, type GuideViewport } from './geometry'
import type { GuideSelection } from './types'

export interface GuideHit extends GuideSelection, Pick<CanvasGuide, 'axis' | 'position'> {
  /** How far the point was from the guide, in screen pixels. */
  distance: number
}

const REACH = 5

/** The guide nearest to a point on screen, within `reach` pixels of it. */
export function hitTestGuides(
  graph: SceneGraph,
  pageId: string,
  viewport: GuideViewport,
  x: number,
  y: number,
  reach = REACH
): GuideHit | null {
  if (!graph.hasNode(pageId)) return null
  const near = guideOwnersOnPage(graph, pageId).flatMap((owner) =>
    owner.guides.flatMap((guide): GuideHit[] => {
      const line = getGuideScreenSegment(graph, owner, guide, viewport)
      const distance = distanceToGuideSegment(x, y, line)
      if (!(distance <= reach)) return []
      const { id: guideId, axis, position } = guide
      return [{ ownerId: owner.id, guideId, axis, position, distance }]
    })
  )
  return minBy(near, ({ distance }) => distance) ?? null
}
