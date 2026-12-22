import { describe, expect, test } from 'bun:test'

import {
  createBreakpoint,
  createPrototypeReaction,
  normalizeLabel,
  prototypeFlowMap,
  SceneGraph,
  suggestScreenLinks
} from '@kalka/scene-graph'

const SOLID = {
  type: 'SOLID' as const,
  color: { r: 0, g: 0, b: 0, a: 1 },
  opacity: 1,
  visible: true
}

function site() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const screen = (name: string, x: number) =>
    graph.createNode('FRAME', pageId, { name, x, y: 0, width: 1440, height: 900 })
  const home = screen('Accueil', 0)
  const pricing = screen('Kalka – Pricing', 1600)
  const login = screen('Login page', 3200)
  const nav = graph.createNode('FRAME', home.id, { name: 'Nav', width: 1440, height: 80 })
  const logo = graph.createNode('FRAME', nav.id, { name: 'Logo', width: 80, height: 32 })
  const pricingLink = graph.createNode('TEXT', nav.id, { text: 'Tarifs', fontSize: 14 })
  const button = graph.createNode('FRAME', nav.id, {
    name: 'Button',
    width: 120,
    height: 40,
    fills: [SOLID]
  })
  const buttonLabel = graph.createNode('TEXT', button.id, { text: 'Sign in →', fontSize: 14 })
  const heading = graph.createNode('TEXT', home.id, { text: 'Pricing', fontSize: 48 })
  const seePlans = graph.createNode('TEXT', home.id, { text: 'Voir les tarifs', fontSize: 16 })
  const sentence = graph.createNode('TEXT', home.id, {
    text: 'Our pricing is simple and fair for every team',
    fontSize: 16
  })
  const pricingLogo = graph.createNode('FRAME', pricing.id, { name: 'logo', width: 80, height: 32 })
  return {
    graph,
    pageId,
    home,
    pricing,
    login,
    logo,
    pricingLink,
    button,
    buttonLabel,
    heading,
    seePlans,
    sentence,
    pricingLogo
  }
}

describe('suggestScreenLinks', () => {
  test('links labels that name another screen, through synonyms and languages', () => {
    const { graph, pageId, pricing, login, pricingLink, button, heading, seePlans, sentence } =
      site()
    const links = suggestScreenLinks(graph, pageId)
    expect(links).toContainEqual({
      sourceId: pricingLink.id,
      destinationId: pricing.id,
      label: 'Tarifs'
    })
    // The click goes on the button around the label, not on its text.
    expect(links).toContainEqual({
      sourceId: button.id,
      destinationId: login.id,
      label: 'Sign in →'
    })
    // A label that holds a screen's name as whole words leads there; a sentence does not.
    expect(links).toContainEqual({
      sourceId: seePlans.id,
      destinationId: pricing.id,
      label: 'Voir les tarifs'
    })
    expect(links.some((link) => link.sourceId === sentence.id)).toBe(false)
    // A large heading names a section; it leads nowhere.
    expect(links.some((link) => link.sourceId === heading.id)).toBe(false)
  })

  test('logos lead home, except on the home screen', () => {
    const { graph, pageId, home, logo, pricingLogo } = site()
    const links = suggestScreenLinks(graph, pageId)
    expect(links).toContainEqual({
      sourceId: pricingLogo.id,
      destinationId: home.id,
      label: 'logo'
    })
    expect(links.some((link) => link.sourceId === logo.id)).toBe(false)
  })

  test('leaves layers that already do something alone', () => {
    const { graph, pageId, login, button } = site()
    graph.updateNode(button.id, { reactions: [createPrototypeReaction(login.id)] })
    const links = suggestScreenLinks(graph, pageId)
    expect(links.some((link) => link.sourceId === button.id)).toBe(false)
  })

  test('ignores breakpoint copies and needs two screens', () => {
    const { graph, pageId, home } = site()
    createBreakpoint(graph, home.id, 390, 'Accueil phone')
    const sources = suggestScreenLinks(graph, pageId).map((link) => link.sourceId)
    for (const id of sources) expect(graph.getNode(id)?.responsiveSource ?? null).toBeNull()

    const lonely = new SceneGraph()
    const onlyPage = lonely.getPages()[0].id
    const only = lonely.createNode('FRAME', onlyPage, { name: 'Home', width: 1440, height: 900 })
    lonely.createNode('TEXT', only.id, { text: 'Home', fontSize: 14 })
    expect(suggestScreenLinks(lonely, onlyPage)).toEqual([])
  })
})

describe('prototypeFlowMap', () => {
  test('lays screens out by clicks from the start', () => {
    const { graph, pageId, home, pricing, login, pricingLink, button } = site()
    graph.updateNode(pricingLink.id, { reactions: [createPrototypeReaction(pricing.id)] })
    const map = prototypeFlowMap(graph, pageId)
    expect(map.startId).toBe(home.id)
    expect(map.links).toEqual([
      { from: home.id, to: pricing.id, sourceId: pricingLink.id, label: 'Tarifs', overlay: false }
    ])
    const depth = Object.fromEntries(map.screens.map((screen) => [screen.id, screen.depth]))
    expect(depth).toEqual({ [home.id]: 0, [pricing.id]: 1, [login.id]: null })

    graph.updateNode(button.id, { reactions: [createPrototypeReaction(login.id)] })
    const next = prototypeFlowMap(graph, pageId)
    expect(next.links.find((link) => link.to === login.id)?.label).toBe('Sign in →')
  })
})

test('normalizeLabel drops accents, case and punctuation', () => {
  expect(normalizeLabel('  À propos → ')).toBe('a propos')
  expect(normalizeLabel("S'inscrire")).toBe('s inscrire')
})
