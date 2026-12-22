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
