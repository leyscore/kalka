import type { Vector } from '../primitives'
import type { Fill } from './paint'

export type HandleMirroring = 'NONE' | 'ANGLE' | 'ANGLE_AND_LENGTH'
export type WindingRule = 'NONZERO' | 'EVENODD'

/** A point of a network, and how the outline turns there where that differs from the layer's. */
export interface VectorVertex extends Vector {
  handleMirroring?: HandleMirroring
  cornerRadius?: number
  strokeCap?: string
  strokeJoin?: string
}

/** A curve from one vertex to another, by index; its tangents are relative to its ends. */
export interface VectorSegment
  extends Record<'start' | 'end', number>, Record<'tangentStart' | 'tangentEnd', Vector> {}

export interface VectorRegion {
  windingRule: WindingRule
  /** Each loop lists the segments around it. */
  loops: number[][]
  /**
   * The region's own paints, as Figma keeps them on a region's style: an empty list fills it with
   * nothing, and none fills it with the layer's fills.
   */
  fills?: Fill[]
}

export interface VectorNetwork {
  vertices: VectorVertex[]
  segments: VectorSegment[]
  regions: VectorRegion[]
}

/** An outline ready to draw, as the path commands `.fig` files pack into bytes. */
export interface GeometryPath {
  commandsBlob: Uint8Array
  windingRule: WindingRule
  /** Resolved paints for geometry using a format-specific style override. */
  fills?: Fill[]
  /** Shared fill style attached to this geometry region, when available. */
  fillStyleId?: string
}

/** The sweep of an ellipse, in radians, and its hole as a share of the radius. */
export type ArcData = Record<'startingAngle' | 'endingAngle' | 'innerRadius', number>
