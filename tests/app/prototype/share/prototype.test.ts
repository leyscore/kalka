import { describe, expect, test } from 'bun:test'

import {
  createNodeAction,
  createPrototypeReaction,
  SceneGraph,
  type PrototypeReaction
} from '@kalka/scene-graph'

import {
  buildClientPrototype,
  prototypeLinks,
  prototypeScreens,
  splitFontFaces
} from '@/app/prototype/share/prototype'

function page() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0]?.id
  if (!pageId) throw new Error('fixture')
  const details = graph.createNode('FRAME', pageId, { name: 'Details', x: 500, y: 20 })
  const home = graph.createNode('FRAME', pageId, { name: 'Home', x: 0, y: 0 })
  const below = graph.createNode('FRAME', pageId, { name: 'Below', x: 0, y: 2000 })
  const hidden = graph.createNode('FRAME', pageId, { name: 'Hidden', x: 900, visible: false })
  const button = graph.createNode('RECTANGLE', home.id, { name: 'Button' })
  return { graph, pageId, home, details, below, hidden, button }
}

const back: PrototypeReaction = {
  trigger: { type: 'ON_CLICK', delay: 0, keyCodes: [] },
  actions: [{ type: 'BACK' }]
}

describe('a page as a client prototype', () => {
  test('screens are the visible top-level frames, row by row', () => {
    const { graph, pageId, home, details, below } = page()
    expect(prototypeScreens(graph, pageId).map((node) => node.id)).toEqual([
      home.id,
      details.id,
      below.id
    ])
  })

  test('a click leads to the screen holding its destination, or back', () => {
    const { graph, pageId, home, details, button } = page()
    const inner = graph.createNode('RECTANGLE', details.id, { name: 'Card' })
    graph.updateNode(button.id, { reactions: [createPrototypeReaction(inner.id)] })
    graph.updateNode(inner.id, { reactions: [back] })
    const links = prototypeLinks(graph, prototypeScreens(graph, pageId))
    expect(links).toContainEqual({
      screen: home.id,
      node: button.id,
      target: { kind: 'screen', id: details.id }
    })
    expect(links).toContainEqual({ screen: details.id, node: inner.id, target: { kind: 'back' } })
  })

  test('a scroll, a hover and an unsafe address lead nowhere', () => {
    const { graph, pageId, home, details, button } = page()
    graph.updateNode(button.id, {
      reactions: [
        {
          ...createPrototypeReaction(details.id),
          trigger: { type: 'ON_HOVER', delay: 0, keyCodes: [] }
        },
        { trigger: back.trigger, actions: [createNodeAction(details.id, 'SCROLL_TO')] }
      ]
    })
    graph.updateNode(home.id, {
      reactions: [
        {
          trigger: back.trigger,
          actions: [{ type: 'URL', url: 'file:///etc/passwd', openInNewTab: true }]
        }
      ]
    })
    expect(prototypeLinks(graph, prototypeScreens(graph, pageId))).toEqual([])
  })

  test('font faces are sent once for every screen', () => {
    const face = '@font-face { font-family: A; src: url(data:font/woff2;base64,AA) }'
    const split = splitFontFaces(`<style>${face} body { margin: 0 }</style>`)
    expect(split.fonts).toEqual([face])
    expect(split.html).not.toContain('@font-face')
  })

  test('the prototype starts where asked, on a screen it holds', async () => {
    const { graph, pageId, home, details } = page()
    const render = async (_graph: SceneGraph, id: string) =>
      `<style>@font-face { font-family: A }</style><div>${id}</div>`
    const options = { graph, pageId, name: 'Shop', render }
    const asked = await buildClientPrototype({ ...options, start: details.id })
    expect(asked?.start).toBe(details.id)
    expect(asked?.screens).toHaveLength(3)
    expect(asked?.fonts).toBe('@font-face { font-family: A }')
    const unknown = await buildClientPrototype({ ...options, start: 'missing' })
    expect(unknown?.start).toBe(home.id)
  })

  test('a page with no screen has no prototype', async () => {
    const graph = new SceneGraph()
    const pageId = graph.getPages()[0]?.id ?? ''
    const render = async () => ''
    expect(await buildClientPrototype({ graph, pageId, name: '', start: null, render })).toBeNull()
  })
})
