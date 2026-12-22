import { describe, expect, test } from 'bun:test'

import {
  animationKeyframesCSS,
  defaultLayerAnimation,
  exportHTMLBundle,
  hasCustomAnimation,
  layerAnimationOf,
  layerAnimationReplay,
  layerAnimationStyles,
  layerInteractionClasses,
  layerInteractionOf,
  sceneNodeToDesignDocument
} from '@kalka/dom-css/export'
import { SceneGraph } from '@kalka/scene-graph'

function setup() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]?.id ?? ''
  const hero = graph.createNode('FRAME', page, { name: 'Hero', width: 400, height: 300 })
  const list = graph.createNode('FRAME', hero.id, { name: 'Features', layoutMode: 'VERTICAL' })
  const items = [0, 1, 2].map((index) =>
    graph.createNode('FRAME', list.id, { name: `Feature ${index}`, width: 100, height: 40 })
  )
  return { graph, hero, list, items }
}

function write(graph: SceneGraph, styles: Map<string, Record<string, string>>) {
  for (const [id, style] of styles) graph.updateNode(id, { style })
}

describe('layer animations', () => {
  test('a preset is written as CSS on the layer and read back with its settings', () => {
    const { graph, hero } = setup()
    const animation = { ...defaultLayerAnimation('slide'), delay: 200, smoothness: 0.5 }
    write(graph, layerAnimationStyles(graph, hero, animation))
    const node = graph.getNode(hero.id)
    expect(node?.style.animation).toBe(
      'kalka-slide 600ms cubic-bezier(0.21, 0.5, 0.65, 1) 200ms both'
    )
    expect(node && layerAnimationOf(graph, node)).toEqual(animation)
  })

  test('a cascade staggers the items and is removed from them with the layer’s', () => {
    const { graph, list, items } = setup()
    write(graph, layerAnimationStyles(graph, list, defaultLayerAnimation('cascade')))
    const delays = items.map((item) => graph.getNode(item.id)?.style.animation?.split(' ').at(-2))
    expect(delays).toEqual(['0ms', '80ms', '160ms'])
    const node = graph.getNode(list.id)
    expect(node && layerAnimationOf(graph, node)?.preset).toBe('cascade')
    if (node) write(graph, layerAnimationStyles(graph, node, null))
    expect(items.map((item) => graph.getNode(item.id)?.style.animation)).toEqual([
      undefined,
      undefined,
      undefined
    ])
    expect(graph.getNode(list.id)?.style['--kalka-cascade']).toBeUndefined()
  })

  test('a parallax follows scrolling and a marquee loops', () => {
    const { graph, hero, list } = setup()
    write(graph, layerAnimationStyles(graph, hero, defaultLayerAnimation('parallax')))
    write(graph, layerAnimationStyles(graph, list, defaultLayerAnimation('marquee')))
    expect(graph.getNode(hero.id)?.style).toMatchObject({
      animation: 'kalka-parallax linear both',
      'animation-timeline': 'view()'
    })
    expect(graph.getNode(list.id)?.style.animation).toBe('kalka-marquee 20000ms linear infinite')
  })

  test('an animation written by hand is kept apart from the presets', () => {
    const { graph, hero } = setup()
    graph.updateNode(hero.id, { style: { animation: 'spin 2s infinite' } })
    const node = graph.getNode(hero.id)
    expect(node && layerAnimationOf(graph, node)).toBeNull()
    expect(node && hasCustomAnimation(node)).toBe(true)
  })

  test('the canvas replays each cascading item in turn', () => {
    const { graph, list, items } = setup()
    const steps = layerAnimationReplay(graph, list, defaultLayerAnimation('cascade'))
    expect(steps.map((step) => [step.id, step.options.delay])).toEqual(
      items.map((item, index) => [item.id, index * 80])
    )
  })

  test('exported pages carry the keyframes their layers play, and only those', async () => {
    const { graph, hero } = setup()
    write(graph, layerAnimationStyles(graph, hero, defaultLayerAnimation('appear')))
    const document = {
      ...sceneNodeToDesignDocument(graph, hero.id, { includeSourceIds: false }),
      sourceGraph: graph
    }
    for (const html of ['standalone', 'fragment'] as const) {
      const { files } = await exportHTMLBundle(document, { html })
      const page = String(files[0]?.content)
      expect(page).toContain('@keyframes kalka-appear')
      expect(page).not.toContain('@keyframes kalka-slide')
    }
    expect(animationKeyframesCSS('color: red')).toBe('')

    const written = '<p style="animation: kalka-blur 700ms both">Bread</p>'
    const { files } = await exportHTMLBundle(document, { written, fonts: 'none' })
    expect(String(files[0]?.content)).toContain('@keyframes kalka-blur')
    expect(String(files[0]?.content)).toContain(written)
  })
})

describe('slide direction, bounce, hover and press', () => {
  test('a slide from the left with a bounce reads back as set and replays from there', () => {
    const { graph, hero } = setup()
    const animation = {
      ...defaultLayerAnimation('slide'),
      direction: 'right' as const,
      distance: 60,
      bounce: 0.5
    }
    write(graph, layerAnimationStyles(graph, hero, animation))
    const node = graph.getNode(hero.id)
    expect(node?.style).toMatchObject({ '--kalka-from-x': '-60px', '--kalka-bounce': '0.5' })
    expect(node?.style.animation).toStartWith('kalka-slide 600ms linear(0, ')
    expect(node && layerAnimationOf(graph, node)).toEqual({ ...animation, smoothness: 0.7 })
    const [step] = node ? layerAnimationReplay(graph, node, animation) : []
    expect(step?.keyframes[0]).toMatchObject({ translate: '-60px 0' })
  })

  test('a slide up by the default distance needs no variables', () => {
    const { graph, hero } = setup()
    write(graph, layerAnimationStyles(graph, hero, defaultLayerAnimation('slide')))
    expect(Object.keys(graph.getNode(hero.id)?.style ?? {})).toEqual(['animation'])
  })

  test('hover and press are classes the exported page styles', () => {
    const { graph, hero } = setup()
    const htmlClasses = layerInteractionClasses(['card'], { hover: 'grow', press: 'shrink' })
    graph.updateNode(hero.id, { htmlClasses })
    expect(htmlClasses).toEqual(['card', 'kalka-hover-grow', 'kalka-press-shrink'])
    const node = graph.getNode(hero.id)
    expect(node && layerInteractionOf(node)).toEqual({ hover: 'grow', press: 'shrink' })
    expect(layerInteractionClasses(htmlClasses, { hover: 'none', press: 'none' })).toEqual(['card'])
    const css = animationKeyframesCSS('<div class="card kalka-hover-grow kalka-press-shrink">')
    expect(css).toContain('.kalka-hover-grow:hover{scale:1.04}')
    expect(css).toContain('.kalka-press-shrink:active{scale:0.96}')
    expect(css).not.toContain('kalka-hover-lift')
  })
})
