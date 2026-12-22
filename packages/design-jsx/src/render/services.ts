import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import type { Color } from '@kalka/scene-graph/primitives'

import type { TreeNode } from '../tree'

/** What an `<svg>` element holds. Its shapes are in `body` as markup, in `elements`, or in both. */
export interface SVGSource {
  body: string
  elements: TreeNode[]
  props: Record<string, unknown>
}

/** Where artwork goes, in which color, and how big it is before `overrides` change it. */
export interface ArtworkPlacement {
  parentId: string
  color: Color
  size: number
  overrides: Partial<SceneNode>
}

/**
 * What drawing design JSX needs from an engine. Vector paths stay in the engine's own terms, as
 * `Artwork`: it comes out of `icon` and `svg` and goes back to `createArtwork` untouched.
 */
export interface DesignJSXServices<Artwork> {
  /** The icon with a name such as `lucide:heart`; null when no set has it. */
  icon(name: string, size: number): Promise<Artwork | null>
  /** The shapes of inline SVG at a size; null when there are none it can draw. */
  svg(source: SVGSource, size: number): Artwork | null
  /** Draws artwork as layers and returns the outermost. */
  createArtwork(graph: SceneGraph, artwork: Artwork, placement: ArtworkPlacement): SceneNode
  /** Lays the document out, called once after all the roots are drawn. */
  layout(graph: SceneGraph): void
  /**
   * Runs a design JSX string somewhere else and returns its roots, for a page whose policy
   * forbids `eval`. When it is missing or returns null, the string runs here.
   */
  evaluate?(jsx: string): Promise<TreeNode[] | null>
}
