import { expect } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { readingWritten, writtenSource, type SceneNode } from '@kalka/scene-graph'

import { addDrawing } from '#core/tools/html/drawing'

import { expectDefined } from './assert'

interface DrawnPage {
  /** The rules of the page. */
  css?: string
  /** What the browser reads in the place of a text of the markup, such as a `class`. */
  read?: Readonly<Record<string, string>>
}

/** An editor on a page that is one `<svg>` of 100 by 100 pixels, with the layers it draws. */
export function setupDrawing(
  inside: string,
  attributes = 'viewBox="0 0 100 100"',
  { css, read = {} }: DrawnPage = {}
) {
  const head = css === undefined ? '' : `<style>${css}</style>`
  const html = `${head}<main><svg ${attributes}>${inside}</svg></main>`
  const editor = createEditor()
  const { graph } = editor
  const written = { html }
  const source = expectDefined(writtenSource(written))
  const elements = source.elements(source.outline()[0].id)
  const idOf = (tag: string) => expectDefined(elements.find((it) => it.name === tag)).id
  const markup = source.marked(idOf('svg'), 'data-kalka-element')
  const ids = { artboard: '', svg: '' }
  // As if the page had just been read: nothing here is an edit of its code.
  readingWritten(graph, () => {
    const size = { width: 100, height: 100 }
    ids.artboard = graph.createNode('FRAME', editor.state.currentPageId, {
      ...size,
      written,
      writtenElement: idOf('main')
    }).id
    ids.svg = graph.createNode('FRAME', ids.artboard, {
      ...size,
      name: 'svg',
      writtenElement: idOf('svg')
    }).id
    const drawn = Object.entries(read).reduce(
      (text, [written, computed]) => text.replaceAll(written, computed),
      markup.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"')
    )
    addDrawing(graph, ids.svg, drawn)
  })
  const code = () => expectDefined(graph.getNode(ids.artboard)?.written).html
  const insideOf = (text: string) => text.replace(/^.*?<main><svg[^>]*>|<\/svg><\/main>$/gs, '')
  const layer = (name: string, nth = 0): SceneNode =>
    expectDefined(
      graph
        .flattenTree(ids.svg)
        .map(({ node }) => node)
        .filter((node) => node.name === name || node.text === name)
        .at(nth)
    )
  return {
    editor,
    svg: expectDefined(graph.getNode(ids.svg)),
    layer,
    inside: () => insideOf(code()),
    /** Makes an edit, tells what the SVG then holds, and checks that undo gives it all back. */
    edit(change: () => void): string {
      const was = code()
      change()
      const edited = code()
      editor.undoAction()
      expect(code()).toBe(was)
      editor.redoAction()
      expect(code()).toBe(edited)
      return insideOf(edited)
    }
  }
}
