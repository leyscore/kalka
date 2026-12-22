import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import {
  findNodesByName,
  focusNodes,
  focusNodesByName,
  focusNodesOnTheirPage,
  type FocusStore
} from '@/app/editor/selection/focus'

/** A document on its Home page, with a Shop and a Blog page, and what was done in its editor. */
function documentOf(home: string[] = [], shop: string[] = [], blog: string[] = []) {
  const graph = new SceneGraph()
  const pages = { home: graph.getPages()[0].id, shop: '', blog: '' }
  pages.shop = graph.addPage('Shop').id
  pages.blog = graph.addPage('Blog').id
  const add = (parentId: string, name: string, type: SceneNode['type'] = 'FRAME') =>
    graph.createNode(type, parentId, { name }).id
  const layers = {
    home: home.map((name) => add(pages.home, name)),
    shop: shop.map((name) => add(pages.shop, name)),
    blog: blog.map((name) => add(pages.blog, name))
  }

  const done: string[] = []
  let switches = 0
  const store: FocusStore = {
    graph,
    state: { currentPageId: pages.home },
    select: (ids) => void done.push(`select ${ids.join(', ')}`),
    zoomToSelection: () => void done.push('zoom'),
    loadPageNodes: async (id) => void done.push(`load ${id}`),
    switchPage: async (id) => {
      switches++
      store.state.currentPageId = id
      done.push(`show ${id}`)
    },
    pageSwitchCount: () => switches
  }
  return { graph, pages, layers, add, store, done }
}

describe('finding layers by name', () => {
  test('takes the exact name, at any depth, in the order of the page', () => {
    const { graph, pages, layers, add } = documentOf(['Card', 'Button'])
    const group = add(layers.home[0], 'Group', 'GROUP')
    const inside = add(group, 'Button', 'RECTANGLE')
    add(group, 'Button/Primary')
    add(group, 'button', 'TEXT')
    expect(findNodesByName(graph, pages.home, 'Button')).toEqual([inside, layers.home[1]])
    expect(findNodesByName(graph, pages.home, 'Missing')).toEqual([])
  })

  test('shows all of them at once on the page on screen, and looks no further', async () => {
    const { store, layers, done } = documentOf(['Button', 'Button'], ['Button'])
    expect(await focusNodesByName(store, 'Button')).toBe('found')
    expect(done).toEqual([`select ${layers.home.join(', ')}`, 'zoom'])
  })

  test('then looks page by page, without showing the ones that have none', async () => {
    const { store, pages, layers, done } = documentOf(['Card'], ['Card'], ['Button'])
    expect(await focusNodesByName(store, 'Button')).toBe('found')
    expect(done).toEqual([
      `load ${pages.shop}`,
      `load ${pages.blog}`,
      `show ${pages.blog}`,
      `select ${layers.blog[0]}`,
      'zoom'
    ])
  })

  test('leaves the view where it is when no page has the name', async () => {
    const { store, pages, done } = documentOf(['Card'])
    expect(await focusNodesByName(store, 'Button')).toBe('missing')
    expect(done).toEqual([`load ${pages.shop}`, `load ${pages.blog}`])
    expect(store.state.currentPageId).toBe(pages.home)
  })

  test('gives way to a page the user goes to during the search', async () => {
    const { store, pages, done } = documentOf([], ['Button'])
    store.loadPageNodes = () => store.switchPage(pages.blog)
    expect(await focusNodesByName(store, 'Button')).toBe('superseded')
    expect(done).toEqual([`show ${pages.blog}`])
  })

  test('gives way to one the user asked for while the page found was opening', async () => {
    const { store, pages, done } = documentOf([], ['Button'])
    const { switchPage, pageSwitchCount } = store
    let askedByUser = 0
    store.pageSwitchCount = () => pageSwitchCount() + askedByUser
    store.switchPage = async (id) => {
      await switchPage(id)
      askedByUser++
    }
    expect(await focusNodesByName(store, 'Button')).toBe('superseded')
    expect(done).toEqual([`load ${pages.shop}`, `show ${pages.shop}`])
  })
})

describe('showing layers known by ID', () => {
  test('leaves out those deleted since', () => {
    const { graph, store, layers, done } = documentOf(['Card', 'Button'])
    const [card, button] = layers.home
    graph.deleteNode(card)
    expect(focusNodes(store, [card])).toBe(false)
    expect(done).toEqual([])
    expect(focusNodes(store, [card, button])).toBe(true)
    expect(done).toEqual([`select ${button}`, 'zoom'])
  })

  test('goes to the page of the first one, for all those on it', async () => {
    const { store, pages, layers, done } = documentOf(['Card'], ['Hero', 'Footer'])
    const [hero, footer] = layers.shop
    const ids = ['gone', hero, ...layers.home, footer]
    expect(await focusNodesOnTheirPage(store, ids)).toBe(true)
    expect(done).toEqual([`show ${pages.shop}`, `select ${hero}, ${footer}`, 'zoom'])
    expect(await focusNodesOnTheirPage(store, ['gone'])).toBe(false)
  })
})
