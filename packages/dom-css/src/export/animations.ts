// Layer animations: a few presets a designer sets from the Prototype tab, written as plain CSS on
// the layer (`animation: kalka-appear 600ms … both`). Their keyframes are fixed and named
// `kalka-*`: pages that play them, the presenter and exported pages, add the rules they use.
// The canvas leaves them out, so a design is edited at rest and only replays on request.

import type { CSSDeclarations, SceneGraph, SceneNode } from '@kalka/scene-graph'

import { ALL_INTERACTION_CSS, interactionCSS } from './interactions'

export const LAYER_ANIMATION_PRESETS = [
  'appear',
  'slide',
  'zoom',
  'blur',
  'rotate',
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
  /** 0 settles without overshooting; up to 1, it springs past its place and back. */
  bounce: number
  /** Where a slide, and a cascade's items, move towards. */
  direction: SlideDirection
  /** How far, in pixels, a slide travels. */
  distance: number
}

export const SLIDE_DIRECTIONS = ['up', 'down', 'left', 'right'] as const
export type SlideDirection = (typeof SLIDE_DIRECTIONS)[number]

const DEFAULT_DISTANCE = 24
/** Where a slide starts from, as CSS variables its keyframes read, when not the default. */
const FROM_X = '--kalka-from-x'
const FROM_Y = '--kalka-from-y'
/** The bounce a spring easing was made from, so it reads back as set. */
const BOUNCE_PROPERTY = '--kalka-bounce'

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
    from: { opacity: 0, translate: `var(${FROM_X}, 0) var(${FROM_Y}, ${DEFAULT_DISTANCE}px)` },
    duration: 600,
    smoothness: 0.7
  },
  zoom: {
    keyframes: 'kalka-zoom',
    from: { opacity: 0, scale: '0.8' },
    duration: 500,
    smoothness: 0.8
  },
  blur: {
    keyframes: 'kalka-blur',
    from: { opacity: 0, filter: 'blur(12px)' },
    duration: 700,
    smoothness: 0.6
  },
  rotate: {
    keyframes: 'kalka-rotate',
    from: { opacity: 0, rotate: '-8deg', scale: '0.94' },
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
const ANIMATION_VARIABLES = new Set([CASCADE_PROPERTY, FROM_X, FROM_Y, BOUNCE_PROPERTY])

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

const KEYFRAME_NAME = /\bkalka-(appear|slide|zoom|blur|rotate|marquee|parallax)\b/g

/**
 * The `@keyframes` rules the CSS or HTML given plays, and the rules of the hover and press effects
 * it uses, for a page to carry them.
 */
export function animationKeyframesCSS(source: string): string {
  const names = new Set([...source.matchAll(KEYFRAME_NAME)].map((match) => match[0]))
  const keyframes = [...names]
    .toSorted()
    .map((name) => KEYFRAME_RULES[name] ?? '')
    .join('')
  return keyframes + interactionCSS(source)
}

/** Every preset's `@keyframes` and effect rules, for a page that plays any layer, such as the presenter. */
export const ALL_ANIMATION_KEYFRAMES_CSS =
  Object.values(KEYFRAME_RULES).join('') + ALL_INTERACTION_CSS

const round = (value: number) => Math.round(value * 100) / 100

const clamp = (value: number) => Math.min(1, Math.max(0, value))

/**
 * A spring as a CSS `linear()` easing: a damped oscillation that settles by the end of the
 * duration, overshooting more the higher the bounce.
 */
function springEasing(bounce: number): string {
  const damping = 1 - 0.75 * clamp(bounce)
  const frequency = 6.9 / damping
  const damped = frequency * Math.sqrt(1 - damping * damping)
  const points = Array.from({ length: 33 }, (_, index) => {
    const t = index / 32
    const decay = Math.exp(-damping * frequency * t)
    const value =
      1 - decay * (Math.cos(damped * t) + ((damping * frequency) / damped) * Math.sin(damped * t))
    return index === 32 ? 1 : Math.round(value * 1000) / 1000
  })
  return `linear(${points.join(', ')})`
}

/** The easing curve for a smoothness from 0 to 1, or a spring when it bounces. */
export function animationEasing(smoothness: number, bounce = 0): string {
  if (bounce > 0) return springEasing(bounce)
  const t = clamp(smoothness)
  if (t === 0) return 'linear'
  return `cubic-bezier(${round(0.25 - 0.09 * t)}, ${round(t)}, ${round(1 - 0.7 * t)}, 1)`
}

function smoothnessOf(easing: string): number {
  if (easing.startsWith('linear(')) return 0.7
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
    smoothness: definition.smoothness,
    bounce: 0,
    direction: 'up',
    distance: DEFAULT_DISTANCE
  }
}

/** Where a slide starts, as `translate` takes it: below the layer to slide up. */
function slideOffset(direction: SlideDirection, distance: number): { x: string; y: string } {
  const d = `${Math.round(distance)}px`
  const back = `${-Math.round(distance)}px`
  if (direction === 'down') return { x: '0', y: back }
  if (direction === 'left') return { x: d, y: '0' }
  if (direction === 'right') return { x: back, y: '0' }
  return { x: '0', y: d }
}

function slides(preset: LayerAnimationPreset): boolean {
  return preset === 'slide' || preset === 'cascade'
}

/** The CSS variables a slide starting elsewhere than 24px below needs, and its bounce. */
function animationVariables(animation: LayerAnimation): CSSDeclarations {
  const variables: CSSDeclarations = {}
  if (slides(animation.preset)) {
    const offset = slideOffset(animation.direction, animation.distance)
    if (offset.x !== '0') variables[FROM_X] = offset.x
    if (offset.y !== `${DEFAULT_DISTANCE}px`) variables[FROM_Y] = offset.y
  }
  if (animation.bounce > 0) variables[BOUNCE_PROPERTY] = String(round(animation.bounce))
  return variables
}

/** Direction and distance read back from a slide's variables. */
function slideOf(style: CSSDeclarations): Pick<LayerAnimation, 'direction' | 'distance'> {
  const x = Number.parseFloat(style[FROM_X] ?? '0') || 0
  const y = Number.parseFloat(style[FROM_Y] ?? `${DEFAULT_DISTANCE}`) || 0
  if (x !== 0) return { direction: x > 0 ? 'left' : 'right', distance: Math.abs(x) }
  return { direction: y < 0 ? 'down' : 'up', distance: Math.abs(y) }
}

/**
 * A preset's keyframes for Web Animations, from where it starts to the layer at rest, with a
 * slide's direction and distance written out, since an element replaying it has no variables.
 */
export function animationPresetKeyframes(
  preset: LayerAnimationPreset,
  animation?: Pick<LayerAnimation, 'direction' | 'distance'>
): AnimationKeyframe[] {
  const definition = preset === 'cascade' ? PRESETS.slide : PRESETS[preset]
  if (!slides(preset)) return [definition.from, definition.to ?? {}]
  const offset = slideOffset(animation?.direction ?? 'up', animation?.distance ?? DEFAULT_DISTANCE)
  return [{ ...definition.from, translate: `${offset.x} ${offset.y}` }, {}]
}

/** Whether a preset's setting means something: a parallax has no duration, a loop no easing. */
export function animationSettings(preset: LayerAnimationPreset) {
  const definition = preset === 'cascade' ? PRESETS.slide : PRESETS[preset]
  const timed = !definition.scroll && !definition.loop
  return {
    duration: !definition.scroll,
    delay: timed,
    smoothness: timed,
    bounce: timed,
    direction: slides(preset)
  }
}

function animationValue(animation: LayerAnimation, keyframes: string, delay: number): string {
  const preset = animation.preset === 'cascade' ? PRESETS.slide : PRESETS[animation.preset]
  if (preset.scroll) return `${keyframes} linear both`
  if (preset.loop) return `${keyframes} ${Math.round(animation.duration)}ms linear infinite`
  const easing = animationEasing(animation.smoothness, animation.bounce)
  return `${keyframes} ${Math.round(animation.duration)}ms ${easing} ${Math.round(delay)}ms both`
}

const VALUE =
  /^(kalka-[a-z]+)\s+(?:(\d+)ms\s+)?(linear\([^)]*\)|linear|cubic-bezier\([^)]*\))\s*(?:(\d+)ms\s+)?/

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
      ([property]) => !ANIMATION_PROPERTY.test(property) && !ANIMATION_VARIABLES.has(property)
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
      smoothness: parsed ? smoothnessOf(parsed.easing) : PRESETS.slide.smoothness,
      bounce: bounceOf(first?.style ?? {}),
      ...slideOf(first?.style ?? {})
    }
  }
  const parsed = parseValue(node.style.animation)
  const preset = parsed ? presetOfKeyframes(parsed.keyframes) : null
  if (!parsed || !preset) return null
  return {
    preset,
    duration: parsed.duration ?? PRESETS[preset].duration,
    delay: parsed.delay,
    smoothness: smoothnessOf(parsed.easing),
    bounce: bounceOf(node.style),
    ...slideOf(preset === 'slide' ? node.style : {})
  }
}

function bounceOf(style: CSSDeclarations): number {
  return clamp(Number.parseFloat(style[BOUNCE_PROPERTY] ?? '0') || 0)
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
          ...animationVariables(animation),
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
    ...animationVariables(animation),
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
  const keyframes = animationPresetKeyframes(animation.preset, animation)
  const timing = (delay: number): AnimationReplayTiming => ({
    duration: definition.loop ? Math.min(animation.duration, 4000) : animation.duration,
    delay: definition.scroll ? 0 : delay,
    easing:
      definition.loop || definition.scroll
        ? 'linear'
        : animationEasing(animation.smoothness, animation.bounce),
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
