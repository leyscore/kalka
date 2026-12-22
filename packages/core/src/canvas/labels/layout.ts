import { readIcon, type SceneNode } from '@kalka/scene-graph'
import type { Rect, Size, Vector } from '@kalka/scene-graph/primitives'

import {
  COMPONENT_LABEL_FONT_SIZE,
  COMPONENT_LABEL_GAP,
  COMPONENT_LABEL_ICON_GAP,
  COMPONENT_LABEL_ICON_SIZE,
  LABEL_FONT_SIZE,
  LABEL_OFFSET_Y,
  SECTION_TITLE_FONT_SIZE,
  SECTION_TITLE_GAP,
  SECTION_TITLE_HEIGHT,
  SECTION_TITLE_PADDING_X
} from '#core/constants'

import type { LabelViewport } from './cache'

/**
 * The zoom below which frames' names are not shown: that far out, names cut to a few letters
 * would lie over the frames in the row above.
 */
const FRAME_LABEL_MIN_ZOOM = 0.1

export type LabelKind = 'section' | 'component' | 'frame'

/** Where a label's parts go, in screen pixels from the corner of the layer it names. */
export interface LabelLayout {
  kind: LabelKind
  bounds: Rect
  /** The top left of the text. */
  text: Vector
  icon: Rect | null
  fontSize: number
  fontWeight: number
  /** How wide the text can be before it is cut short. */
  maxTextWidth: number
}

/**
 * Whether a frame shows its name above it: a frame on the page or in a section, as Figma titles
 * them. An icon is a glyph rather than an artboard, so it goes untitled like a vector.
 */
export function hasFrameTitle(node: SceneNode, parentType: string | undefined): boolean {
  if (node.type !== 'FRAME' || readIcon(node)) return false
  return parentType === undefined || parentType === 'CANVAS' || parentType === 'SECTION'
}

/** Whether labels of a kind show at a zoom: frames' names go when the view is far out. */
export function labelsShownAt(kind: LabelKind, zoom: number): boolean {
  return zoom >= FRAME_LABEL_MIN_ZOOM || kind !== 'frame'
}

/** A section's title: a tag of a fixed height over its corner, or in it for a nested section. */
function titleLayout(screenWidth: number, inside: boolean, text?: Size): LabelLayout | null {
  const left = inside ? SECTION_TITLE_GAP : 0
  const top = inside ? left : -(SECTION_TITLE_HEIGHT + SECTION_TITLE_GAP)
  const room = screenWidth - left
  if (room <= 0) return null
  const { width, height } = text ?? { width: screenWidth, height: SECTION_TITLE_FONT_SIZE }
  const padding = 2 * SECTION_TITLE_PADDING_X
  return {
    kind: 'section',
    fontSize: SECTION_TITLE_FONT_SIZE,
    fontWeight: 600,
    icon: null,
    bounds: {
      x: left,
      y: top,
      width: Math.min(width + padding, room),
      height: SECTION_TITLE_HEIGHT
    },
    text: { x: left + SECTION_TITLE_PADDING_X, y: top + (SECTION_TITLE_HEIGHT - height) / 2 },
    maxTextWidth: Math.max(1, room - padding)
  }
}

const NAMES = {
  frame: { fontSize: LABEL_FONT_SIZE, gap: LABEL_OFFSET_Y, iconSize: 0, indent: 0 },
  component: {
    fontSize: COMPONENT_LABEL_FONT_SIZE,
    gap: COMPONENT_LABEL_GAP,
    iconSize: COMPONENT_LABEL_ICON_SIZE,
    indent: COMPONENT_LABEL_ICON_SIZE + COMPONENT_LABEL_ICON_GAP
  }
}

/** A frame's or a component's name: plain text over its corner, after an icon for a component. */
function nameLayout(
  kind: keyof typeof NAMES,
  screenWidth: number,
  inside: boolean,
  text?: Size
): LabelLayout | null {
  const { fontSize, gap, iconSize, indent } = NAMES[kind]
  if (screenWidth <= indent) return null
  const top = inside && kind === 'component' ? gap : -gap - fontSize
  const drop = fontSize * 0.25
  const icon = iconSize > 0 ? { x: 0, y: top + drop, width: iconSize, height: iconSize } : null
  const iconBottom = icon ? icon.y + iconSize - top : 0
  return {
    kind,
    fontSize,
    fontWeight: 400,
    icon,
    bounds: {
      x: 0,
      y: top,
      width: Math.min(indent + (text?.width ?? screenWidth), screenWidth),
      height: Math.max(text?.height ?? fontSize, iconBottom)
    },
    text: { x: indent, y: top },
    maxTextWidth: screenWidth - indent
  }
}

/**
 * Lays out the label of a layer `screenWidth` pixels wide, or null when it has no room. Without
 * the size of its text it is as wide as the layer, which is the room its text can take.
 */
export function labelLayout(
  kind: LabelKind,
  screenWidth: number,
  inside = false,
  text?: Size
): LabelLayout | null {
  if (kind === 'section') return titleLayout(screenWidth, inside, text)
  return nameLayout(kind, screenWidth, inside, text)
}

/** How far, in screen pixels, a label can reach outside the layer it names. */
const REACH = Math.max(
  SECTION_TITLE_GAP + SECTION_TITLE_HEIGHT,
  ...Object.values(NAMES).map(({ gap, fontSize }) => gap + fontSize)
)

/**
 * The viewport widened by how far labels reach outside their layers, so a layer just outside the
 * view whose name is inside it still has its name drawn and clickable.
 */
export function labelViewport<T extends LabelViewport>(viewport: T, zoom: number): T {
  const reach = REACH / zoom
  const { x, y, w, h } = viewport
  return { ...viewport, x: x - reach, y: y - reach, w: w + 2 * reach, h: h + 2 * reach }
}
