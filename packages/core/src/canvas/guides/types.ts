import type { CanvasGuide } from '@kalka/scene-graph/guides'

import type { MeasurementSegment } from '#core/canvas/overlays/measurement'

/** Names a guide by the page or frame it belongs to. */
export type GuideSelection = Record<'ownerId' | 'guideId', string>

/** A guide being placed, or the one at `source` being moved. */
export interface GuidePreview extends Pick<CanvasGuide, 'axis' | 'position'> {
  source?: GuideSelection
  ownerId: string
}

/** The distance from a guide to the layer it is nearest to. */
export interface GuideRedline {
  segment: MeasurementSegment
  targetId: string
}

const NO_GUIDES = { preview: null, hovered: null, selected: null, redline: null }

export interface GuideOverlayState extends Record<'hovered' | 'selected', GuideSelection | null> {
  redline: GuideRedline | null
  preview: GuidePreview | null
}

export const createGuideOverlayState = (): GuideOverlayState => ({ ...NO_GUIDES })
