import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { DesignTokens } from './tokens/references'

/** CSS properties by name, as in `background-color`. */
export type DesignStyleDeclaration = Record<string, string>

/** A rectangle in pixels, measured from the top left corner of what was rendered. */
export interface LayoutBox {
  x: number
  y: number
  width: number
  height: number
}

/** The part of a node only a browser can tell. */
interface Rendered {
  /** Where the browser put it. */
  layoutBox?: LayoutBox
  /** Whether it only shows once the `<dialog>` or popover it is, or the `<details>` it is in, opens. */
  isClosed?: boolean
}

export interface DesignText extends Rendered {
  type: 'text'
  text: string
  /** For text that starts partway through a line and wraps: how far from the start of its box. */
  firstLineIndent?: number
}

/** What an element changes about its style in windows up to `maxWidth` pixels wide. */
export interface MediaStyle {
  maxWidth: number
  style: DesignStyleDeclaration
}

/** What an element changes about its style while a control it is in, or it itself, is in a state. */
export interface StateStyle {
  /** When it applies, with `&` for the element: `.switch[data-state="checked"] &`. */
  selector: string
  style: DesignStyleDeclaration
  /** Only in windows up to this many pixels wide. */
  maxWidth?: number
}

export interface DesignElement extends Rendered {
  type: 'element'
  tagName: string
  attrs: Record<string, string>
  /** What its `style` attribute says, or what an export has to write there. */
  inlineStyle?: DesignStyleDeclaration
  /** What it ends up with once stylesheets and inheritance have had their say. */
  computedStyle?: DesignStyleDeclaration
  mediaStyles?: MediaStyle[]
  /** For an export with a stylesheet, those with fewer conditions first. */
  stateStyles?: StateStyle[]
  children: DesignNode[]
  /** The layer it was made from, in an export. */
  sourceSceneNode?: SceneNode
  sourceSceneNodeId?: string
  /**
   * For an inline `<svg>`, a file of its own that draws the same: the colors a stylesheet gave
   * its shapes are written on them. It comes in as one picture.
   */
  drawnSVG?: string
}

export type DesignNode = DesignElement | DesignText

/** A design in the terms of the DOM, halfway between layers and markup in either direction. */
export interface DesignDocument {
  type: 'document'
  children: DesignNode[]
  /** The window it was rendered in as a whole page, and the style of its body there. */
  viewport?: { width: number; height: number; bodyStyle: DesignStyleDeclaration }
  /** The document an export is made from. */
  sourceGraph?: SceneGraph
  /** The variables an export refers to, which its stylesheet has to declare. */
  tokens?: DesignTokens
}

export interface CSSComputeOptions {
  /** Everything the browser computes, and not only what a layer can hold. */
  includeBrowserDefaults?: boolean
  /**
   * Renders the content as a whole page, in a window of this width, to come in as an artboard.
   * Without it the content is a fragment, in a box 1000px wide, and stays one.
   */
  viewportWidth?: number
  /**
   * How wide the window is that content keeping its own root renders in, which `@media` rules and
   * viewport units read. 1000px when left out; {@link viewportWidth} sets its own.
   */
  windowWidth?: number
  /** Loads nothing from the network, for a page that has all it shows, and waits for all of that. */
  offline?: boolean
  /**
   * The layer the content is written into. A root with `inset: 0` fills its content box, and the
   * content inherits its text styles, such as `color`.
   */
  container?: { width: number; height: number; style: Record<string, string> }
}

/** Something that knows CSS: the browser, or what stands in for it elsewhere. */
export interface CSSRuntime {
  parseHTML(html: string): DesignDocument
  /** A copy of the document with `computedStyle` filled in, and boxes where there is a layout. */
  computeStyles(
    document: DesignDocument,
    cssText?: string,
    options?: CSSComputeOptions
  ): Promise<DesignDocument>
}
