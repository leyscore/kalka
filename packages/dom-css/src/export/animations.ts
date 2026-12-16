// Layer animations: a few presets a designer sets from the Prototype tab, written as plain CSS on
// the layer (`animation: kalka-appear 600ms … both`). Their keyframes are fixed and named
// `kalka-*`: pages that play them, the presenter and exported pages, add the rules they use.
// The canvas leaves them out, so a design is edited at rest and only replays on request.

import type { CSSDeclarations, SceneGraph, SceneNode } from '@kalka/scene-graph'

export const LAYER_ANIMATION_PRESETS = [
  'appear',
  'slide',
  'cascade',
  'marquee',
  'parallax'
] as const
export type LayerAnimationPreset = (typeof LAYER_ANIMATION_PRESETS)[number]

/** One step of an animation, as CSS properties: `@keyframes` or Web Animations alike. */
export type AnimationKeyframe = Record<string, string | number>

/** When a replayed animation plays, as Web Animations takes it. */
export interface AnimationReplayTiming {
  duration: number
  delay: number
  easing: string
  fill: 'backwards'
}

export interface LayerAnimation {
  preset: LayerAnimationPreset
  /** Milliseconds; a marquee's is one full loop, a parallax has none, it follows scrolling. */
  duration: number
  /** Milliseconds before it starts; in a cascade, before the first item. */
  delay: number
  /** 0 moves at an even pace, 1 starts fast and settles softly. */
  smoothness: number
}

/** What each preset changes, and the settings it starts from. */
interface PresetDefinition {
  keyframes: string
  /** The starting point, Web Animations style, for replaying on the canvas. */
  from: AnimationKeyframe
  to?: AnimationKeyframe
  duration: number
  smoothness: number
  /** Repeats forever at an even pace. */
  loop?: boolean
  /** Follows scrolling rather than time. */
  scroll?: boolean
}

const PRESETS: Record<Exclude<LayerAnimationPreset, 'cascade'>, PresetDefinition> = {
  appear: {
    keyframes: 'kalka-appear',
    from: { opacity: 0, scale: '0.96' },
    duration: 600,
    smoothness: 0.7
  },
  slide: {
    keyframes: 'kalka-slide',
    from: { opacity: 0, translate: '0 24px' },
    duration: 600,
    smoothness: 0.7
  },
  marquee: {
    keyframes: 'kalka-marquee',
    from: { translate: '0 0' },
    to: { translate: '-50% 0' },
    duration: 20_000,
    smoothness: 0,
    loop: true
  },
  parallax: {
    keyframes: 'kalka-parallax',
    from: { translate: '0 -12%' },
    to: { translate: '0 12%' },
    duration: 1200,
    smoothness: 0,
    scroll: true
  }
}

/** A cascade plays a slide on each item, this much later than the one before. */
export const CASCADE_STEP_MS = 80
/** Marks the layer whose children cascade, with the step between them. */
const CASCADE_PROPERTY = '--kalka-cascade'
const ANIMATION_PROPERTY = /^animation(-|$)/

function keyframeCSS(frame: AnimationKeyframe): string {
  return Object.entries(frame)
    .map(([property, value]) => `${property}:${String(value)}`)
    .join(';')
}

/** The `@keyframes` rule of each preset, by its name. */
const KEYFRAME_RULES: Record<string, string> = Object.fromEntries(
  Object.values(PRESETS).map((preset) => [
    preset.keyframes,
    `@keyframes ${preset.keyframes}{from{${keyframeCSS(preset.from)}}${preset.to ? `to{${keyframeCSS(preset.to)}}` : ''}}`
  ])
)

const KEYFRAME_NAME = /\bkalka-(appear|slide|marquee|parallax)\b/g

/** The `@keyframes` rules the CSS or HTML given plays, for a page to carry them. */
export function animationKeyframesCSS(source: string): string {
  const names = new Set([...source.matchAll(KEYFRAME_NAME)].map((match) => match[0]))
  return [...names]
    .toSorted()
    .map((name) => KEYFRAME_RULES[name] ?? '')
    .join('')
}

/** Every preset's `@keyframes`, for a page that plays any layer, such as the presenter. */
export const ALL_ANIMATION_KEYFRAMES_CSS = Object.values(KEYFRAME_RULES).join('')

const round = (value: number) => Math.round(value * 100) / 100

/** The easing curve for a smoothness from 0 to 1. */
export function animationEasing(smoothness: number): string {
  const t = Math.min(1, Math.max(0, smoothness))
  if (t === 0) return 'linear'
  return `cubic-bezier(${round(0.25 - 0.09 * t)}, ${round(t)}, ${round(1 - 0.7 * t)}, 1)`
}

function smoothnessOf(easing: string): number {
  if (easing === 'linear') return 0
  const match = /^cubic-bezier\(\s*[\d.]+\s*,\s*([\d.]+)/.exec(easing)
  return match ? Math.min(1, Math.max(0, Number(match[1]))) : 0.7
}

/** The settings a preset starts with. */
export function defaultLayerAnimation(preset: LayerAnimationPreset): LayerAnimation {
  const definition = preset === 'cascade' ? PRESETS.slide : PRESETS[preset]
  return {
    preset,
    duration: preset === 'cascade' ? 500 : definition.duration,
    delay: 0,
    smoothness: definition.smoothness
  }
}

/** A preset's keyframes for Web Animations, from where it starts to the layer at rest. */
export function animationPresetKeyframes(preset: LayerAnimationPreset): AnimationKeyframe[] {
  const definition = preset === 'cascade' ? PRESETS.slide : PRESETS[preset]
  return [definition.from, definition.to ?? {}]
}

/** Whether a preset's setting means something: a parallax has no duration, a loop no easing. */
export function animationSettings(preset: LayerAnimationPreset) {
  const definition = preset === 'cascade' ? PRESETS.slide : PRESETS[preset]
  return {
    duration: !definition.scroll,
    delay: !definition.scroll && !definition.loop,
    smoothness: !definition.scroll && !definition.loop
  }
}

function animationValue(animation: LayerAnimation, keyframes: string, delay: number): string {
  const preset = animation.preset === 'cascade' ? PRESETS.slide : PRESETS[animation.preset]
  if (preset.scroll) return `${keyframes} linear both`
  if (preset.loop) return `${keyframes} ${Math.round(animation.duration)}ms linear infinite`
  const easing = animationEasing(animation.smoothness)
  return `${keyframes} ${Math.round(animation.duration)}ms ${easing} ${Math.round(delay)}ms both`
}

const VALUE = /^(kalka-[a-z]+)\s+(?:(\d+)ms\s+)?(linear|cubic-bezier\([^)]*\))\s*(?:(\d+)ms\s+)?/

interface ParsedValue {
  keyframes: string
  duration: number | null
  easing: string
  delay: number
}

function parseValue(value: string | undefined): ParsedValue | null {
  const match = value ? VALUE.exec(value.trim()) : null
  if (!match?.[1] || !match[3]) return null
  return {
    keyframes: match[1],
    duration: match[2] ? Number(match[2]) : null,
    easing: match[3],
    delay: match[4] ? Number(match[4]) : 0
  }
}

function presetOfKeyframes(keyframes: string): Exclude<LayerAnimationPreset, 'cascade'> | null {
  for (const [preset, definition] of Object.entries(PRESETS))
    if (definition.keyframes === keyframes)
      return preset as Exclude<LayerAnimationPreset, 'cascade'>
  return null
}

function withoutAnimation(style: CSSDeclarations): CSSDeclarations {
  return Object.fromEntries(
    Object.entries(style).filter(
      ([property]) => !ANIMATION_PROPERTY.test(property) && property !== CASCADE_PROPERTY
    )
  )
}

/** Whether the layer plays an animation that is not one of the presets, written by hand. */
export function hasCustomAnimation(node: Pick<SceneNode, 'style'>): boolean {
  const value = node.style.animation || node.style['animation-name']
  return !!value && value !== 'none' && !parseValue(node.style.animation)
}

/** The preset animation the layer plays, read back from its CSS, or null. */
export function layerAnimationOf(graph: SceneGraph, node: SceneNode): LayerAnimation | null {
  if (node.style[CASCADE_PROPERTY]) {
    const first = graph.getChildren(node.id).find((child) => parseValue(child.style.animation))
    const parsed = parseValue(first?.style.animation)
    return {
      preset: 'cascade',
      duration: parsed?.duration ?? 500,
      delay: parsed?.delay ?? 0,
      smoothness: parsed ? smoothnessOf(parsed.easing) : PRESETS.slide.smoothness
    }
  }
  const parsed = parseValue(node.style.animation)
  const preset = parsed ? presetOfKeyframes(parsed.keyframes) : null
  if (!parsed || !preset) return null
  return {
    preset,
    duration: parsed.duration ?? PRESETS[preset].duration,
    delay: parsed.delay,
    smoothness: smoothnessOf(parsed.easing)
  }
}

/**
 * The new CSS of each layer an animation change touches: the layer itself, and in a cascade the
 * items that play it. `null` removes the layer's animation, and a cascade's from its items.
 */
export function layerAnimationStyles(
  graph: SceneGraph,
  node: SceneNode,
  animation: LayerAnimation | null
): Map<string, CSSDeclarations> {
  const styles = new Map<string, CSSDeclarations>()
  const children = graph.getChildren(node.id)
  const wasCascade = !!node.style[CASCADE_PROPERTY]
  const base = withoutAnimation(node.style)
  if (wasCascade || animation?.preset === 'cascade')
    for (const child of children) styles.set(child.id, withoutAnimation(child.style))
  if (!animation) {
    styles.set(node.id, base)
    return styles
  }
  if (animation.preset === 'cascade') {
    styles.set(node.id, { ...base, [CASCADE_PROPERTY]: `${CASCADE_STEP_MS}ms` })
    children
      .filter((child) => child.visible)
      .forEach((child, index) =>
        styles.set(child.id, {
          ...withoutAnimation(child.style),
          animation: animationValue(
            animation,
            PRESETS.slide.keyframes,
            animation.delay + index * CASCADE_STEP_MS
          )
        })
      )
    return styles
  }
  const preset = PRESETS[animation.preset]
  const style: CSSDeclarations = {
    ...base,
    animation: animationValue(animation, preset.keyframes, animation.delay)
  }
  if (preset.scroll) style['animation-timeline'] = 'view()'
  styles.set(node.id, style)
  return styles
}

/**
 * How to replay an animation on elements that do not carry its keyframes, such as the canvas's:
 * the element of each layer that moves, with its keyframes and timing.
 */
export function layerAnimationReplay(
  graph: SceneGraph,
  node: SceneNode,
  animation: LayerAnimation
): { id: string; keyframes: AnimationKeyframe[]; options: AnimationReplayTiming }[] {
  const definition = animation.preset === 'cascade' ? PRESETS.slide : PRESETS[animation.preset]
  const keyframes = animationPresetKeyframes(animation.preset)
  const timing = (delay: number): AnimationReplayTiming => ({
    duration: definition.loop ? Math.min(animation.duration, 4000) : animation.duration,
    delay: definition.scroll ? 0 : delay,
    easing: animationEasing(definition.loop || definition.scroll ? 0 : animation.smoothness),
    fill: 'backwards'
  })
  if (animation.preset !== 'cascade')
    return [{ id: node.id, keyframes, options: timing(animation.delay) }]
  return graph
    .getChildren(node.id)
    .filter((child) => child.visible)
    .map((child, index) => ({
      id: child.id,
      keyframes,
      options: timing(animation.delay + index * CASCADE_STEP_MS)
    }))
}
