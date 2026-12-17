import { describe, expect, test } from 'bun:test'

import {
  applyPersona,
  createEditor,
  darkModes,
  personaAvailable,
  personaVariables,
  resolvePlayState
} from '@kalka/core/editor'
import { SceneGraph } from '@kalka/scene-graph'

function setup() {
  const graph = new SceneGraph()
  const editor = createEditor({ graph })
  const page = editor.state.currentPageId
  const screen = graph.createNode('FRAME', page, { name: 'Inbox', width: 1280, height: 800 })
  const list = graph.createNode('FRAME', screen.id, { name: 'Messages' })
  const rows = [0, 1, 2].map((index) => {
    const row = graph.createNode('FRAME', list.id, { name: `Row ${index}` })
    graph.createNode('TEXT', row.id, { name: 'Sender', text: 'John Doe' })
    return row
  })
  const badge = graph.createNode('TEXT', screen.id, { text: '3' })
  return { graph, editor, screen, rows, badge }
}

describe('personas', () => {
  test('dark mode picks each collection’s dark mode, and needs one', () => {
    const { graph } = setup()
    expect(personaAvailable(graph, 'dark')).toBe(false)
    const colors = graph.createCollection('Colors')
    const dark = graph.createMode(colors.id, 'Dark')
    expect(darkModes(graph)).toEqual({ [colors.id]: dark ?? '' })
    expect(personaAvailable(graph, 'dark')).toBe(true)
    const set = { values: {}, modes: { [colors.id]: 'chosen' } }
    expect(personaVariables(graph, set, 'dark')?.modes[colors.id]).toBe('chosen')
    expect(personaVariables(graph, undefined, 'dark')?.modes[colors.id]).toBe(dark ?? '')
  })

  test('a new user sees empty lists and zero counts, on a copy only', () => {
    const { graph, screen, rows, badge } = setup()
    const copy = resolvePlayState(graph, screen.id, new Map(), undefined, (shown) =>
      applyPersona(shown, screen.id, 'new')
    )
    expect(rows.map((row) => copy.getNode(row.id)?.visible)).toEqual([false, false, false])
    expect(copy.getNode(badge.id)?.text).toBe('0')
    expect(graph.getNode(rows[0]?.id ?? '')?.visible).toBe(true)
  })

  test('on a phone the screen is as wide as the phone', () => {
    const { graph, screen } = setup()
    const copy = resolvePlayState(graph, screen.id, new Map(), undefined, (shown) =>
      applyPersona(shown, screen.id, 'mobile', { width: 393 })
    )
    expect(copy.getNode(screen.id)?.width).toBe(393)
  })

  test('on a phone a desktop screen narrows its paddings and wraps its text', () => {
    const { graph, screen } = setup()
    graph.updateNode(screen.id, { layoutMode: 'VERTICAL', paddingLeft: 80, paddingRight: 80 })
    const title = graph.createNode('TEXT', screen.id, {
      text: 'A long headline',
      width: 1120,
      textAutoResize: 'HEIGHT'
    })
    const copy = resolvePlayState(graph, screen.id, new Map(), undefined, (shown) =>
      applyPersona(shown, screen.id, 'mobile', { width: 393 })
    )
    expect(copy.getNode(screen.id)?.paddingLeft).toBe(20)
    expect(copy.getNode(title.id)?.width).toBeLessThanOrEqual(353)
    expect(graph.getNode(title.id)?.width).toBe(1120)
  })

  test('changing who it is seen as starts the presentation again', () => {
    const { editor, screen } = setup()
    editor.startPlay({ startId: screen.id })
    editor.setPlayPersona('loaded')
    expect(editor.state.play).toMatchObject({ revision: 1, persona: 'loaded' })
    editor.presentFrom(screen.id)
    expect(editor.state.play?.persona).toBe('loaded')
  })
})
