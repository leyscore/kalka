import { expect } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { setKeepsWrittenHTML, writtenSource, type SceneNode } from '@kalka/scene-graph'

import { addDrawing } from '#core/tools/html/drawing'

import { expectDefined } from './assert'

/** An editor on a page that is one `<svg>` of 100 by 100 pixels, with the layers it draws. */
export function setupDrawing(inside: string, attributes = 'viewBox="0 0 100 100"') {
  const html = `<main><svg ${attributes}>${inside}</svg></main>`
  const editor = createEditor()
  const { graph } = editor
  setKeepsWrittenHTML(false)
  const written = { html }
  const source = expectDefined(writtenSource(written))
  const elements = source.elements(source.outline()[0].id)
  const idOf = (tag: string) => expectDefined(elements.find((it) => it.name === tag)).id
  const artboard = graph.createNode('FRAME', editor.state.currentPageId, {
    width: 100,
    height: 100,
    written,
    writtenElement: idOf('main')
  })
  const svg = graph.createNode('FRAME', artboard.id, {
    name: 'svg',
    width: 100,
    height: 100,
    writtenElement: idOf('svg')
  })
  const markup = source.marked(idOf('svg'), 'data-kalka-element')
  addDrawing(graph, svg.id, markup.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'))
  setKeepsWrittenHTML(true)
  const code = () => expectDefined(graph.getNode(artboard.id)?.written).html
  const layer = (name: string, nth = 0): SceneNode =>
    expectDefined(
      graph
        .flattenTree(svg.id)
        .map(({ node }) => node)
        .filter((node) => node.name === name || node.text === name)
        .at(nth)
    )
  return {
    editor,
    svg,
    layer,
    inside: () => code().replace(/^<main><svg[^>]*>|<\/svg><\/main>$/g, ''),
    /** Makes an edit, tells what the SVG then holds, and checks that undo gives it all back. */
    edit(change: () => void): string {
      const was = code()
      change()
      const edited = code()
      editor.undoAction()
      expect(code()).toBe(was)
      editor.redoAction()
      expect(code()).toBe(edited)
      return edited.replace(/^<main><svg[^>]*>|<\/svg><\/main>$/g, '')
    }
  }
}
