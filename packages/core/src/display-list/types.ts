/**
 * The Kalka Display List (KDL): what the browser painted for one artboard, as drawing
 * operations in paint order, in CSS pixels from the page's corner. Chromium lays the artboard
 * out once; the list is replayed by CanvasKit at any zoom without a document. It is a cache:
 * the artboard's HTML stays the source of truth, and a list is taken again when it changes.
 */
export const DISPLAY_LIST_VERSION = 2

/** Red, green, blue and alpha, each from 0 to 1, not premultiplied. */
export type DisplayColor = readonly [number, number, number, number]

/** A box: left, top, width, height. */
export type DisplayRect = readonly [number, number, number, number]

/**
 * The radii of a box's corners, clockwise from the top left, each as horizontal then vertical:
 * eight numbers. Absent for square corners.
 */
export type DisplayRadii = readonly [number, number, number, number, number, number, number, number]

/** A gradient stop: its place along the gradient from 0 to 1, then its color. */
export type DisplayStop = readonly [number, number, number, number, number]

export type DisplayGradient =
  | {
      kind: 'linear'
      from: readonly [number, number]
      to: readonly [number, number]
      stops: DisplayStop[]
    }
  | {
      kind: 'radial'
      center: readonly [number, number]
      radiusX: number
      radiusY: number
      stops: DisplayStop[]
    }
  | { kind: 'conic'; center: readonly [number, number]; angle: number; stops: DisplayStop[] }

export type DisplayPaint = DisplayColor | DisplayGradient

/** How an image fits the box it is drawn in, as CSS `object-fit` names it. */
export type DisplayImageFit = 'fill' | 'contain' | 'cover' | 'none' | 'scale-down'

export type DisplayOp =
  /** Fills a box. */
  | { op: 'fill'; rect: DisplayRect; radii?: DisplayRadii; paint: DisplayPaint }
  /** Fills the ring between two boxes: a border or an outline. */
  | {
      op: 'ring'
      outer: DisplayRect
      outerRadii?: DisplayRadii
      inner: DisplayRect
      innerRadii?: DisplayRadii
      color: DisplayColor
    }
  /** A box shadow: `rect` is the box that casts it, before offset and spread. */
  | {
      op: 'shadow'
      rect: DisplayRect
      radii?: DisplayRadii
      x: number
      y: number
      blur: number
      spread: number
      color: DisplayColor
      inset: boolean
    }
  /** One line of text in one style, placed by the browser. */
  | {
      op: 'text'
      /** The line's box as the browser laid it out: its ascent and descent, each rounded. */
      x: number
      top: number
      width: number
      height: number
      text: string
      /** Index into {@link DisplayList.fonts}. */
      font: number
      size: number
      color: DisplayColor
      letterSpacing?: number
      underline?: boolean
      strike?: boolean
    }
  /** An image fit into a box; index into {@link DisplayList.images}. */
  | { op: 'image'; rect: DisplayRect; radii?: DisplayRadii; image: number; fit: DisplayImageFit }
  /** What follows, up to the matching `restore`, draws only inside a box. */
  | { op: 'clip'; rect: DisplayRect; radii?: DisplayRadii }
  /** What follows, up to the matching `restore`, is drawn together, then faded as one. */
  | { op: 'group'; opacity: number }
  | { op: 'restore' }

/** A font a text operation names, to be matched with a font file by whoever replays the list. */
export interface DisplayFont {
  /** The families the style names, the preferred first. */
  families: string[]
  weight: number
  italic: boolean
}

export interface DisplayList {
  version: typeof DISPLAY_LIST_VERSION
  /** The page's size in CSS pixels. */
  width: number
  height: number
  ops: DisplayOp[]
  fonts: DisplayFont[]
  /** The address of each image, as the page named it. */
  images: string[]
  /**
   * What the list could not describe, such as a filter or a blend mode, each once. A list with
   * any does not draw what the browser drew: a picture taken by the browser stands in for it.
   */
  unsupported: string[]
}
