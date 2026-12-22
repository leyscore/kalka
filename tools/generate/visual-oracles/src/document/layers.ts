import * as v from 'valibot'

/** A layer's box on the page, and the layer it sits in. */
const LayerSchema = v.object({
  id: v.string(),
  name: v.string(),
  type: v.string(),
  parent: v.nullable(v.string()),
  x: v.number(),
  y: v.number(),
  width: v.number(),
  height: v.number()
})
export const LayersSchema = v.array(LayerSchema)
export type Layer = v.InferOutput<typeof LayerSchema>

/** For `kalka eval`: the root and what shows in it. */
export function layersScript(rootId: string): string {
  return `
const layers = [];
const visit = (node, parent) => {
  if (!node || node.visible === false) return;
  const { id, name, type, absoluteBoundingBox: box } = node;
  if (box) layers.push({ id, name, type, parent, x: box.x, y: box.y, width: box.width, height: box.height });
  for (const child of node.children ?? []) visit(child, id);
};
visit(figma.getNodeById(${JSON.stringify(rootId)}), null);
return JSON.stringify(layers);
`
}

const describeBox = ({ x, y, width, height }: Layer) =>
  `${Math.round(x)},${Math.round(y)} ${Math.round(width)}×${Math.round(height)}`

/** Where a layer sits in its parent; the root sits where it is on the page. */
function placements(layers: readonly Layer[]) {
  const byId = new Map(layers.map((layer) => [layer.id, layer]))
  return new Map(
    layers.map((layer) => {
      const parent = layer.parent === null ? undefined : byId.get(layer.parent)
      return [layer.id, { layer, x: layer.x - (parent?.x ?? 0), y: layer.y - (parent?.y ?? 0) }]
    })
  )
}

/**
 * The layers whose own place or size changed by a pixel or more, the largest changes first. A
 * layer that only follows its parent is not listed.
 */
export function movedLayers(stored: readonly Layer[], laidOut: readonly Layer[]) {
  const before = placements(stored)
  return [...placements(laidOut).values()]
    .flatMap(({ layer, x, y }) => {
      const saved = before.get(layer.id)
      if (!saved) return []
      const offset = Math.hypot(x - saved.x, y - saved.y)
      const size =
        Math.abs(layer.width - saved.layer.width) + Math.abs(layer.height - saved.layer.height)
      if (offset < 1 && size < 1) return []
      const { id, name, type } = layer
      return [
        {
          id,
          name,
          type,
          offset,
          size,
          stored: describeBox(saved.layer),
          laidOut: describeBox(layer)
        }
      ]
    })
    .toSorted((a, b) => b.offset + b.size - a.offset - a.size)
}
