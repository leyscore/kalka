import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

import type { DesignTokens } from './tokens/references'

export type DesignNode = DesignElement | DesignText

export interface DesignDocument {
  type: 'document'
  children: DesignNode[]
  stylesheets?: DesignStyleSheet[]
  sourceGraph?: SceneGraph
  /** Variable references the projection wrote, for Tailwind names and the token stylesheet. */
  tokens?: DesignTokens
  /** The page the content was rendered in: its width and the body's computed style. */
  viewport?: { width: number; height: number; bodyStyle: DesignStyleDeclaration }
}

/** Where a browser laid out a node, relative to the rendered content's top-left corner. */
export interface LayoutBox {
  x: number
  y: number
  width: number
  height: number
}

export interface DesignElement {
  type: 'element'
  tagName: string
  attrs: Record<string, string>
  children: DesignNode[]
  inlineStyle?: DesignStyleDeclaration
  computedStyle?: DesignStyleDeclaration
  sourceSceneNodeId?: string
  sourceSceneNode?: SceneNode
  /** Declarations that apply at narrower viewports, from the layer's breakpoints. */
  mediaStyles?: MediaStyle[]
  /** Where a browser rendered the element, when the document was measured. */
  layoutBox?: LayoutBox
  /**
   * An inline `<svg>` as the browser drew it, each shape's computed paint written on it, so it
   * imports as one image that looks the same rather than as boxes that draw nothing.
   */
  drawnSVG?: string
}

/** A breakpoint's declarations for an element, written in `@media (max-width: …)`. */
export interface MediaStyle {
  maxWidth: number
  style: DesignStyleDeclaration
}

export interface DesignText {
  type: 'text'
  text: string
  /** Where a browser rendered the text, when the document was measured. */
  layoutBox?: LayoutBox
  /** How far into its box the first line starts, for text that begins mid-line and wraps. */
  firstLineIndent?: number
}

export interface DesignStyleSheet {
  type: 'stylesheet'
  cssText: string
  href?: string
}

export type DesignStyleDeclaration = Record<string, string>

export interface CSSComputeOptions {
  includeBrowserDefaults?: boolean
  /**
   * Lay the content out as a page in a window this wide, and import it as one artboard of that
   * width. Left out, content renders 1000px wide and keeps its own root.
   */
  viewportWidth?: number
  /**
   * How wide the window is that content keeping its own root renders in, which `@media` rules and
   * viewport units read. 1000px when left out; {@link viewportWidth} sets its own.
   */
  windowWidth?: number
  /**
   * The layer the content is written into: its content box is what `inset: 0` on a root fills,
   * and `style` the text styles the content inherits from it, such as `color`.
   */
  container?: { width: number; height: number; style: Record<string, string> }
}

export interface CSSRuntime {
  readonly kind: 'browser' | 'headless'
  parseHTML(html: string): DesignDocument
  serializeHTML(document: DesignDocument): string
  computeStyles(
    document: DesignDocument,
    cssText?: string,
    options?: CSSComputeOptions
  ): Promise<DesignDocument>
}
