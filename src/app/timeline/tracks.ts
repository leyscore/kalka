import {
  layerAnimationOf,
  layerMotionOf,
  layerMotionSpan,
  motionOfPreset,
  motionRest,
  motionValueAt,
  orderedKeys,
  type LayerAnimation,
  type MotionEasing,
  type MotionKey,
  type MotionProperty,
  type MotionTrack
} from '@kalka/dom-css/export'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'

/**
 * The edits of the timeline as plain functions: each takes the tracks of a layer and returns those
 * that replace them, so a change is one undo step.
 */

/** Times land on these steps, in milliseconds, and on finer ones when asked. */
export const TIME_STEP = 50
export const FINE_TIME_STEP = 10

export const snapTime = (time: number, step = TIME_STEP) =>
  Math.max(0, Math.round(time / step) * step)

export interface TimelineLayer {
  id: string
  name: string
  /** The keys it has, or those its preset amounts to; empty for a layer that is still. */
  tracks: readonly MotionTrack[]
  /** The preset it plays, whole. */
  preset: LayerAnimation | null
  /** A preset that keys cannot tell: it loops, follows scrolling or moves the layer's items. */
  isBlock: boolean
  span: { start: number; end: number } | null
}

/** A layer as the timeline shows it. */
export function timelineLayer(graph: SceneGraph, node: SceneNode): TimelineLayer {
  const preset = layerAnimationOf(graph, node)
  const tracks = layerMotionOf(node) ?? (preset ? motionOfPreset(preset) : [])
  const span = layerMotionSpan(graph, node)
  return { id: node.id, name: node.name, tracks: tracks ?? [], preset, isBlock: !tracks, span }
}

/** The top-level frame a layer is in, itself included; null for what is not in one. */
export function screenOf(graph: SceneGraph, layerId: string | undefined): SceneNode | null {
  let layer = layerId === undefined ? undefined : graph.getNode(layerId)
  while (layer) {
    const parent = layer.parentId ? graph.getNode(layer.parentId) : undefined
    if (!parent || parent.type === 'CANVAS' || parent.type === 'SECTION')
      return layer.type === 'SECTION' || layer.type === 'CANVAS' ? null : layer
    layer = parent
  }
  return null
}

export const trackOf = (tracks: readonly MotionTrack[], property: MotionProperty) =>
  tracks.find((track) => track.property === property)

/** What a property is at a time, whether or not a track moves it. */
export function valueAt(tracks: readonly MotionTrack[], property: MotionProperty, time: number) {
  const track = trackOf(tracks, property)
  return track ? motionValueAt(track, time) : motionRest(property)
}

function withKeys(
  tracks: readonly MotionTrack[],
  property: MotionProperty,
  change: (keys: readonly MotionKey[]) => readonly MotionKey[]
): MotionTrack[] {
  const known = trackOf(tracks, property)
  const keys = orderedKeys(change(known?.keys ?? []))
  if (!known) return [...tracks, { property, keys }]
  return tracks.map((track) => (track === known ? { property, keys } : track))
}

/** Sets a property at a time, adding a key there when it has none. */
export function setKey(
  tracks: readonly MotionTrack[],
  property: MotionProperty,
  time: number,
  value: readonly number[]
): MotionTrack[] {
  return withKeys(tracks, property, (keys) => {
    const known = keys.find((key) => key.time === time)
    const before = keys.findLast((key) => key.time < time)
    const easing = known?.easing ?? before?.easing ?? 'out'
    return [...keys.filter((key) => key !== known), { time, value, easing }]
  })
}

export function removeKey(tracks: readonly MotionTrack[], property: MotionProperty, time: number) {
  return withKeys(tracks, property, (keys) => keys.filter((key) => key.time !== time))
}

/** Moves the key of one time to another, over any key already there. */
export function moveKey(
  tracks: readonly MotionTrack[],
  property: MotionProperty,
  from: number,
  to: number
) {
  return withKeys(tracks, property, (keys) => {
    const moved = keys.find((key) => key.time === from)
    if (!moved) return keys
    return [...keys.filter((key) => key !== moved && key.time !== to), { ...moved, time: to }]
  })
}

export function setEasing(
  tracks: readonly MotionTrack[],
  property: MotionProperty,
  time: number,
  easing: MotionEasing
) {
  return withKeys(tracks, property, (keys) =>
    keys.map((key) => (key.time === time ? { ...key, easing } : key))
  )
}

/** Moves and stretches a layer's keys so they start and end at these times. */
export function fitKeys(
  tracks: readonly MotionTrack[],
  from: { start: number; end: number },
  to: { start: number; end: number }
): MotionTrack[] {
  const stretch = from.end > from.start ? (to.end - to.start) / (from.end - from.start) : 1
  return tracks.map((track) => ({
    ...track,
    keys: track.keys.map((key) => ({
      ...key,
      time: Math.round(to.start + (key.time - from.start) * stretch)
    }))
  }))
}

const SHORTEST = 2000
/** How long the last moment stays before a video ends. */
const REST_AT_END = 500

/** When everything in a frame has played, in milliseconds. */
export const lastMoment = (layers: readonly Pick<TimelineLayer, 'span'>[]) =>
  Math.max(0, ...layers.map(({ span }) => span?.end ?? 0))

/** How long a ruler is for these layers, with room to go further. */
export function rulerLength(layers: readonly Pick<TimelineLayer, 'span'>[]): number {
  return Math.max(SHORTEST, Math.ceil((lastMoment(layers) * 1.2) / 500) * 500)
}

/** How long a video of them is, to begin with. */
export const videoLength = (layers: readonly Pick<TimelineLayer, 'span'>[]) =>
  Math.max(1000, lastMoment(layers) + REST_AT_END)
