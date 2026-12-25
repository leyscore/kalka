// The keys of a layer, read from its CSS and written back to it.

import type { CSSDeclarations, SceneGraph, SceneNode } from '@kalka/scene-graph'

import {
  CASCADE_STEP_MS,
  layerAnimationOf,
  layerAnimationReplay,
  layerAnimationStyles,
  type AnimationKeyframe,
  type LayerAnimation,
  type LayerAnimationPreset
} from '../animations'
import type { MotionEasing } from './easing'
import {
  motionAnimation,
  motionKeyframesCSS,
  motionRest,
  motionTrackEffect,
  orderedKeys,
  readMotionAnimation,
  type MotionProperty,
  type MotionTrack
} from './track'

/** The tracks of a layer, or null when it has none. */
export function layerMotionOf(node: Pick<SceneNode, 'style'>): MotionTrack[] | null {
  return readMotionAnimation(node.style.animation)
}

/**
 * The new CSS of each layer that setting these tracks touches, taking the place of the animation
 * the layer had. Tracks without keys go; with none left, the layer is still again.
 */
export function layerMotionStyles(
  graph: SceneGraph,
  node: SceneNode,
  tracks: readonly MotionTrack[]
): Map<string, CSSDeclarations> {
  const styles = layerAnimationStyles(graph, node, null)
  const kept = tracks
    .map((track) => ({ ...track, keys: orderedKeys(track.keys) }))
    .filter(({ keys }) => keys.length > 0)
  if (kept.length > 0)
    styles.set(node.id, { ...styles.get(node.id), animation: motionAnimation(kept) })
  return styles
}

/** When a layer's animation starts and ends, in milliseconds; null when time does not move it. */
export function layerMotionSpan(
  graph: SceneGraph,
  node: SceneNode
): { start: number; end: number } | null {
  const times = layerMotionOf(node)?.flatMap(({ keys }) => keys.map(({ time }) => time))
  if (times?.length) return { start: Math.min(...times), end: Math.max(...times) }
  const animation = layerAnimationOf(graph, node)
  if (!animation || animation.preset === 'parallax') return null
  const { delay, duration, preset } = animation
  const items =
    preset === 'cascade' ? graph.getChildren(node.id).filter(({ visible }) => visible).length : 1
  return { start: delay, end: delay + duration + Math.max(0, items - 1) * CASCADE_STEP_MS }
}

type KeyedPreset = Exclude<LayerAnimationPreset, 'cascade' | 'marquee' | 'parallax'>

/** Where each preset starts from, besides invisible; a slide's place depends on its settings. */
const STARTS: Record<KeyedPreset, Partial<Record<MotionProperty, readonly number[]>>> = {
  appear: { scale: [0.96] },
  slide: {},
  zoom: { scale: [0.8] },
  blur: { blur: [12] },
  rotate: { rotation: [-8], scale: [0.94] }
}

const isKeyed = (preset: LayerAnimationPreset): preset is KeyedPreset => preset in STARTS

function slideStart({ direction, distance }: LayerAnimation): readonly number[] {
  if (direction === 'down') return [0, -distance]
  if (direction === 'left') return [distance, 0]
  if (direction === 'right') return [-distance, 0]
  return [0, distance]
}

/**
 * The keys that move a layer as a preset does, to be changed one by one; null for a preset that
 * loops, follows scrolling or moves other layers.
 */
export function motionOfPreset(animation: LayerAnimation): MotionTrack[] | null {
  const { preset, delay, duration, bounce, smoothness } = animation
  if (!isKeyed(preset)) return null
  const starts = {
    opacity: [0],
    ...STARTS[preset],
    ...(preset === 'slide' ? { position: slideStart(animation) } : {})
  }
  let easing: MotionEasing = smoothness > 0 ? 'out' : 'linear'
  if (bounce > 0) easing = 'spring'
  return Object.entries(starts).map(([name, value]) => {
    const property = name as MotionProperty
    return {
      property,
      keys: [
        { time: delay, value, easing },
        { time: delay + duration, value: motionRest(property), easing }
      ]
    }
  })
}

/** The `@keyframes` rules these layers need to play their keys. */
export function layerKeyframesCSS(nodes: Iterable<Pick<SceneNode, 'style'>>): string {
  return motionKeyframesCSS(Array.from(nodes, ({ style }) => style.animation || '').join('\n'))
}

/** An animation of one layer, as Web Animations takes it. */
export interface LayerEffect {
  id: string
  keyframes: AnimationKeyframe[]
  options: KeyframeTiming
}
interface KeyframeTiming {
  duration: number
  delay: number
  easing: string
  fill: 'both'
  iterations?: number
}

/**
 * Everything that time moves when a layer plays, to be stopped at any moment on elements that do
 * not carry its CSS. `tracks` stand in for the layer's own while they are being changed.
 */
export function layerEffects(
  graph: SceneGraph,
  node: SceneNode,
  tracks = layerMotionOf(node)
): LayerEffect[] {
  if (tracks)
    return tracks
      .filter(({ keys }) => keys.length > 0)
      .map((track) => ({ id: node.id, ...motionTrackEffect(track) }))
  const animation = layerAnimationOf(graph, node)
  if (!animation || animation.preset === 'parallax') return []
  const replay = layerAnimationReplay(graph, node, animation)
  if (animation.preset === 'marquee')
    return replay.map(({ id, keyframes, options }) => {
      const timing = { duration: animation.duration, iterations: Number.POSITIVE_INFINITY }
      return { id, keyframes, options: { ...options, ...timing, fill: 'both' } }
    })
  return replay.map(({ id, keyframes, options }) => ({
    id,
    keyframes,
    options: { ...options, fill: 'both' }
  }))
}
