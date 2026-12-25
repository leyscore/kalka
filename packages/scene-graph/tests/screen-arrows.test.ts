import { describe, expect, test } from 'bun:test'

import {
  arrowLabel,
  copyScreenArrows,
  KALKA_PLUGIN_DATA,
  linkableScreenOf,
  linkedWith,
  SceneGraph,
  screenArrowChanges,
  screenArrows
} from '@kalka/scene-graph'

function site() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const home = graph.createNode('FRAME', page, { name: 'Home' }).id
  const section = graph.createNode('SECTION', page, { name: 'Account' }).id
  const login = graph.createNode('FRAME', section, { name: 'Login' }).id
  return { graph, page, home, section, login }
}

function link(graph: SceneGraph, page: string, from: string, to: string, label?: string) {
  const arrows = linkedWith(screenArrows(graph, page), { from, to, label })
  graph.updateNode(page, screenArrowChanges(graph, page, arrows))
}

describe('arrows between screens', () => {
  test('link the screens of a page, those in a section included', () => {
    const { graph, page, home, login } = site()
    link(graph, page, home, login, '  Sign\n in ')
    expect(screenArrows(graph, page)).toMatchObject([{ from: home, to: login, label: 'Sign in' }])
  })

  test('linking two screens again changes the label instead of adding an arrow', () => {
    const { graph, page, home, login } = site()
    link(graph, page, home, login, 'Sign in')
    link(graph, page, home, login)
    expect(screenArrows(graph, page)).toMatchObject([{ label: 'Sign in' }])
    link(graph, page, home, login, 'Log in')
    link(graph, page, login, home, 'Back')
    expect(screenArrows(graph, page).map(({ label }) => label)).toEqual(['Log in', 'Back'])
  })

  test('a layer belongs to the screen around it, and a section is no screen', () => {
    const { graph, section, login } = site()
    const field = graph.createNode('TEXT', login, {}).id
    expect(linkableScreenOf(graph, field)?.id).toBe(login)
    expect(linkableScreenOf(graph, section)).toBeUndefined()
  })

  test('an arrow whose screen is gone or on another page is not there', () => {
    const { graph, page, home, login } = site()
    link(graph, page, home, login)
    graph.reparentNode(login, graph.addPage('Other').id)
    expect(screenArrows(graph, page)).toEqual([])
    graph.reparentNode(login, page)
    expect(screenArrows(graph, page)).toHaveLength(1)
    graph.deleteNode(login)
    expect(screenArrows(graph, page)).toEqual([])
  })

  test('removing the last arrow leaves nothing on the page', () => {
    const { graph, page, home, login } = site()
    link(graph, page, home, login)
    graph.updateNode(page, screenArrowChanges(graph, page, []))
    expect(graph.getNode(page)?.pluginData).toEqual([])
  })

  test('a copy of the page links the copies of its screens', () => {
    const { graph, page, home, section, login } = site()
    link(graph, page, home, login, 'Sign in')
    const copy = graph.addPage('Copy').id
    const copiedHome = graph.cloneTree(home, copy)?.id
    graph.cloneTree(section, copy)
    copyScreenArrows(graph, page, copy)
    const [arrow] = screenArrows(graph, copy)
    expect(arrow.from).toBe(copiedHome ?? '')
    expect(graph.getNode(arrow.to)?.name).toBe('Login')
    expect(arrow.to).not.toBe(login)
    expect(arrow.label).toBe('Sign in')
  })

  test('what a file has that is no arrow is left out, and the others stay', () => {
    const good = { id: 'a', from: '1:1', to: '1:2' }
    const stored = JSON.stringify([good, { ...good, to: '1:3' }, { id: 'b' }, 4])
    expect(KALKA_PLUGIN_DATA.screenArrows.decode(stored)).toEqual([good])
    expect(KALKA_PLUGIN_DATA.screenArrows.decode('{}')).toBeUndefined()
  })

  test('a label is short and on one line', () => {
    expect(arrowLabel('  ')).toBeUndefined()
    expect(arrowLabel('a'.repeat(200))).toHaveLength(80)
  })
})
