import type { SceneGraph, SceneNode, Vector } from '@kalka/scene-graph'

type Placed = Pick<
  SceneNode,
  'type' | 'name' | 'x' | 'y' | 'width' | 'height' | 'rotation' | 'flipX' | 'flipY'
>

/** A turned section and a frame in it turned the other way, each mirrored on demand. */
export function nestedGeometryData(flipX = false, flipY = false) {
  const placed = (
    type: 'SECTION' | 'FRAME',
    name: string,
    [x, y, width, height]: number[],
    rotation: number
  ): Placed => ({ type, name, x, y, width, height, rotation, flipX: false, flipY: false })
  return {
    section: { ...placed('SECTION', 'Rotated section', [140, 140, 500, 350], 25), flipX },
    frame: { ...placed('FRAME', 'Nested frame', [100, 100, 220, 120], -55), flipY }
  }
}

/** The same two layers, on a page. */
export function nestedGeometryFixture(
  graph: SceneGraph,
  parentId: string,
  ...mirrored: Parameters<typeof nestedGeometryData>
) {
  const layers = nestedGeometryData(...mirrored)
  const section = graph.createNode('SECTION', parentId, layers.section)
  return { section, frame: graph.createNode('FRAME', section.id, layers.frame) }
}

/**
 * Where a point of a layer is on its parent, worked out by hand: turned around the center (a
 * line around its start), then mirrored. It must not call Kalka's geometry, which it checks.
 */
export function applyFixtureTransform(layer: Placed, { x, y }: Vector): Vector {
  const { width, height, rotation } = layer
  const [centerX, centerY] = layer.type === 'LINE' ? [0, 0] : [width / 2, height / 2]
  const [sin, cos] = [Math.sin, Math.cos].map((of) => of((rotation / 180) * Math.PI))
  const [right, down] = [x - centerX, y - centerY]
  const across = centerX + cos * right - sin * down
  const along = centerY + sin * right + cos * down
  return {
    x: layer.x + (layer.flipX ? width - across : across),
    y: layer.y + (layer.flipY ? height - along : along)
  }
}
