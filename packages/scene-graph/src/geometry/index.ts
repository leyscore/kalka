export type { VisualBounds } from './extent'
export { computeBounds, Extent, intersectVisualBounds, unionVisualBounds } from './extent'
export {
  degToRad,
  radToDeg,
  rotatePoint,
  rotatedBBox,
  rotatedCorners,
  turnedLayerBox,
  turningPoint
} from './rotation'
export { polygonVertices } from './polygon'
export { effectOverflow, strokeOverflow } from './overflow'
export { strokeTipBounds } from './stroke-tips'
export { geometryBlobBounds, geometryCommandCoordCount } from './path-blob'
export type { VisualBoundsNode } from './visual'
export {
  computeAbsoluteBounds,
  computeDescendantVisualBounds,
  computeVisualBounds,
  nodeVisualBounds
} from './visual'
export { clipBoundsToPolygon, clipPolygon } from './clip'
