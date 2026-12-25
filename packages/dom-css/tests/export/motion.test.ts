import { describe, expect, test } from 'bun:test'

import {
  animationKeyframesCSS,
  defaultLayerAnimation,
  hasCustomAnimation,
  layerAnimationOf,
  layerAnimationStyles,
  layerMotionOf,
  layerMotionSpan,
  layerMotionStyles,
  motionOfPreset,
  motionValueAt,
  type MotionTrack
} from '@kalka/dom-css/export'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

function setup() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]?.id ?? ''
  const hero = graph.createNode('FRAME', page, { name: 'Hero', width: 400, height: 300 })
  return { graph, hero, layer: () => graph.getNode(hero.id) as SceneNode }
}

const fade: MotionTrack = {
  property: 'opacity',
  keys: [
    { time: 200, value: [0], easing: 'out' },
    { time: 800, value: [0.25], easing: 'linear' },
    { time: 1200, value: [1], easing: 'linear' }
  ]
}
const move: MotionTrack = {
  property: 'position',
  keys: [
    { time: 0, value: [-40.5, 12], easing: 'spring' },
    { time: 500, value: [0, 0], easing: 'hold' }
  ]
}

function write(graph: SceneGraph, node: SceneNode, tracks: readonly MotionTrack[]) {
  for (const [id, style] of layerMotionStyles(graph, node, tracks)) graph.updateNode(id, { style })
}

describe('keys on the timeline', () => {
  test('tracks written on a layer read back as they were set', () => {
    const { graph, layer } = setup()
    write(graph, layer(), [fade, move])
    expect(layerMotionOf(layer())).toEqual([fade, move])
    expect(layerMotionSpan(graph, layer())).toEqual({ start: 0, end: 1200 })
    expect(hasCustomAnimation(layer())).toBe(false)
  })

  test('each track gets its keyframes wherever its CSS is found, even escaped in a class', () => {
    const { graph, layer } = setup()
    write(graph, layer(), [fade, move])
    const css = animationKeyframesCSS(`<div class="animate-[${layer().style.animation}]">`)
    expect(css.match(/@keyframes/g)).toHaveLength(2)
    expect(css).toContain('60%{opacity:0.25')
    expect(css).toContain('translate:-40.5px 12px')
  })

  test('keys are kept in order, the last at one time winning, and a track without any goes', () => {
    const { graph, layer } = setup()
    const keys = [
      { time: 500, value: [1], easing: 'linear' as const },
      { time: 0, value: [0], easing: 'linear' as const },
      { time: 500, value: [2], easing: 'linear' as const }
    ]
    write(graph, layer(), [
      { property: 'scale', keys },
      { property: 'blur', keys: [] }
    ])
    const [scale, ...others] = layerMotionOf(layer()) ?? []
    expect(scale?.keys.map(({ time, value }) => [time, value[0]])).toEqual([
      [0, 0],
      [500, 2]
    ])
    expect(others).toEqual([])
    write(graph, layer(), [])
    expect(layer().style.animation).toBeUndefined()
  })

  test('a duration changed by hand stretches the keys', () => {
    const { graph, layer } = setup()
    write(graph, layer(), [fade])
    const animation = layer().style.animation?.replace('1000ms', '2000ms')
    const [track] = layerMotionOf({ style: { animation } }) ?? []
    expect(track?.keys.map(({ time }) => time)).toEqual([200, 1400, 2200])
  })

  test('a value goes from key to key, and holds before the first and after the last', () => {
    const at = (time: number) => motionValueAt(fade, time)[0]
    expect(at(0)).toBe(0)
    expect(at(1000)).toBeCloseTo(0.625)
    expect(at(5000)).toBe(1)
    expect(motionValueAt(move, 600)).toEqual([0, 0])
    // An `out` curve has come further than halfway at half its time.
    expect(at(500)).toBeGreaterThan(0.2)
  })

  test('a preset becomes keys with its timing, and a loop does not', () => {
    const { graph, layer } = setup()
    const slide = { ...defaultLayerAnimation('slide'), delay: 300, direction: 'left' as const }
    write(graph, layer(), motionOfPreset(slide) ?? [])
    const tracks = layerMotionOf(layer()) ?? []
    expect(tracks.map(({ property }) => property)).toEqual(['opacity', 'position'])
    expect(tracks[1]?.keys.map(({ time, value }) => [time, value])).toEqual([
      [300, [24, 0]],
      [900, [0, 0]]
    ])
    expect(layerAnimationOf(graph, layer())).toBeNull()
    expect(motionOfPreset(defaultLayerAnimation('marquee'))).toBeNull()
  })

  test('keys take the place of a preset, and a preset of keys', () => {
    const { graph, layer } = setup()
    for (const [id, style] of layerAnimationStyles(graph, layer(), {
      ...defaultLayerAnimation('zoom'),
      bounce: 0.4
    }))
      graph.updateNode(id, { style })
    write(graph, layer(), [fade])
    expect(Object.keys(layer().style)).toEqual(['animation'])
    for (const [id, style] of layerAnimationStyles(graph, layer(), defaultLayerAnimation('zoom')))
      graph.updateNode(id, { style })
    expect(layerMotionOf(layer())).toBeNull()
    expect(layerAnimationOf(graph, layer())?.preset).toBe('zoom')
  })
})
