import type { DesignJSXElement } from '@kalka/design-jsx'

import type { LayerIssue } from './issues'

/** A layer drawn from an element written on `line`, with the element's runtime type. */
export interface CodeLayer {
  line: number
  type: string
  nodeId: string
}

/**
 * How the code in an editor relates to layers.
 *
 * Generated code has one element for each layer, in pre-order, so `order` pairs them by position.
 * Code a person writes can make many layers from one element (components, `map`) or none, so
 * `lines` says where each drawn layer came from.
 */
export type LayerLinkSource =
  | { kind: 'order'; layerIds: ReadonlyArray<string | null> }
  | { kind: 'lines'; layers: readonly CodeLayer[] }

/** What brings canvas changes into code: layers as Design JSX writes them now. */
export interface LayerSync {
  /** One layer without its children, or `null` for one that has no element. */
  describe: (layerId: string) => DesignJSXElement | null
  /** The code of a whole layer, and the layer of each element in it, in order. */
  snippet: (layerId: string) => { code: string; layerIds: string[] } | null
}

/** The layers behind the code in an editor. */
export interface CodeLayers {
  links: LayerLinkSource | null
  issues: readonly LayerIssue[]
  /** Left out for code that is generated again rather than patched. */
  sync?: LayerSync
}
