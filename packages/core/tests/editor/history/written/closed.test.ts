import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'

import { createEditor } from '@kalka/core/editor'
import {
  isShownOnCanvas,
  openedElements,
  setClosedBoxes,
  setKeepsWrittenHTML,
  writtenSource,
  type NodeType,
  type SceneNode
} from '@kalka/scene-graph'

import { withPagesClosed } from '#core/io/pages-closed'

const PAGE =
  '<main><details><summary>Question</summary><p>Answer</p></details><dialog><h2>Sure?</h2></dialog><p id="last">Last</p></main>'

/** The same page with a popover for a dialog. */
const POPOVER = PAGE.replace('<dialog>', '<div id="dialog" popover>').replace('</dialog>', '</div>')

/** An editor on a page with a closed answer and a closed dialog, with their layers by tag. */
function setup(html = PAGE) {
  const editor = createEditor()
  const { graph } = editor
  setKeepsWrittenHTML(false)
  const written = { html }
  const source = expectDefined(writtenSource(written))
  const elements = source.elements(source.outline()[0].id)
  const layers = new Map<string, string>()
  const add = (type: NodeType, tag: string, parent: string, more: Partial<SceneNode> = {}) => {
    const element = expectDefined(
      elements.find(({ name, attributes }) => (attributes?.id ?? name) === tag)
    )
    const { id } = graph.createNode(type, parent, {
      name: tag,
      width: 100,
      height: 20,
      writtenElement: element.id,
      ...more
    })
    layers.set(tag, id)
    return id
  }
  const main = add('FRAME', 'main', editor.state.currentPageId, { written, height: 60 })
  const details = add('FRAME', 'details', main)
  add('TEXT', 'summary', details, { text: 'Question' })
  add('TEXT', 'p', details, { text: 'Answer', visible: false, y: 20 })
  add('TEXT', 'h2', add('FRAME', 'dialog', main, { visible: false }), { text: 'Sure?' })
  add('TEXT', 'last', main, { text: 'Last', y: 20 })
  setKeepsWrittenHTML(true)
  const idOf = (tag: string) => expectDefined(layers.get(tag))
  return {
    editor,
    graph,
    idOf,
    layer: (tag: string) => expectDefined(graph.getNode(idOf(tag))),
    code: () => graph.getNode(main)?.written?.html
  }
}

describe('a closed dialog and a closed answer of a page', () => {
  beforeEach(() => setKeepsWrittenHTML(true))
  afterEach(() => setKeepsWrittenHTML(false))

  test('show open on the canvas while something in them is selected, and only there', () => {
    const { editor, graph, idOf, layer, code } = setup()
    editor.select([idOf('p')])
    expect([...openedElements(graph).owners]).toEqual([idOf('details')])
    expect(isShownOnCanvas(graph, layer('p'))).toBe(true)
    editor.select([idOf('h2')])
    expect([...openedElements(graph).owners]).toEqual([idOf('dialog')])
    expect(isShownOnCanvas(graph, layer('p'))).toBe(false)
    editor.select([idOf('last')])
    expect(openedElements(graph).owners.size).toBe(0)
    expect(code()).toBe(PAGE)
    expect(layer('p').visible).toBe(false)
  })

  test('take edits in their code and stay closed', () => {
    const { editor, idOf, code } = setup()
    editor.select([idOf('p')])
    editor.updateNodeWithUndo(idOf('p'), { opacity: 0.5 }, 'Opacity')
    expect(code()).toBe(PAGE.replace('<p>', '<p style="opacity: 0.5;">'))
    editor.undoAction()
    expect(code()).toBe(PAGE)
  })

  test('a popover shows for what is selected in it, and hides by a style alone', () => {
    const { editor, graph, idOf, code } = setup(POPOVER)
    editor.select([idOf('h2')])
    expect([...openedElements(graph).owners]).toEqual([idOf('dialog')])
    expect(editor.pageDisclosure(idOf('dialog'))).toMatchObject({ kind: 'popover', isOpen: false })
    editor.updateNodeWithUndo(idOf('dialog'), { visible: true }, 'Show')
    expect(code()).not.toContain('open')
    editor.undoAction()
    expect(code()).toBe(POPOVER)
  })

  test.each([
    ['dialog', '<dialog open'],
    ['p', '<details open']
  ])('showing the layer of %s opens it in the code', (tag, opened) => {
    const { editor, idOf, layer, code } = setup()
    editor.updateNodeWithUndo(idOf(tag), { visible: true }, 'Show')
    expect(code()).toContain(opened)
    editor.undoAction()
    expect(code()).toBe(PAGE)
    expect(layer(tag).visible).toBe(false)
  })

  test('the panel finds the answer from its label', () => {
    const { editor, idOf } = setup()
    const closed = { kind: 'details', isOpen: false }
    expect(editor.pageDisclosure(idOf('details'))).toMatchObject(closed)
    expect(editor.pageDisclosure(idOf('summary'))).toMatchObject(closed)
    expect(editor.pageDisclosure(idOf('last'))).toBeNull()
    editor.selectDisclosed(idOf('details'))
    expect([...editor.state.selectedIds]).toEqual([idOf('p')])
  })

  test('a save keeps where layers are with everything closed', () => {
    const { graph, idOf, layer } = setup()
    expect(withPagesClosed(graph)).toBe(graph)
    graph.updateNode(idOf('last'), { y: 40 })
    setClosedBoxes(
      graph,
      idOf('main'),
      new Map([[idOf('last'), { y: 20, width: 100, height: 20 }]])
    )
    expect(withPagesClosed(graph).getNode(idOf('last'))?.y).toBe(20)
    expect(layer('last').y).toBe(40)
    setClosedBoxes(graph, idOf('main'), null)
    expect(withPagesClosed(graph)).toBe(graph)
  })
})
