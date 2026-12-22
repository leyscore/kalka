export {
  buildStyleOverrideTable,
  decodeVectorNetworkBlob,
  encodeVectorNetworkBlob
} from '@kalka/fig/node-change'
export { fitCircleArc, isClosedThinCrescent, vectorNetworkToCenterlinePath } from './centerline'
export { regenerateFillGeometry } from './fill-geometry'
export {
  findAllHandles,
  findOppositeHandle,
  mirrorHandle,
  vectorHandleId,
  vectorHandleParts,
  type VectorHandleField
} from './handles'
export * from './path-ops'
export { breakAtVertex, deleteVertex, removeVertex, splitSegmentAt } from './points'
export { computeAccurateBounds, nearestPointOnNetwork } from './segment'
export { geometryBlobToPath, vectorNetworkToPath } from './skia'
export * from './stroke-outline'
export * from './vectorize'
