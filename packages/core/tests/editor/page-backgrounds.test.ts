import { afterEach, describe, expect, test } from 'bun:test'

import { createDefaultEditorState, createEditor, type Editor } from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { SceneGraph, type Color } from '@kalka/scene-graph'

const gray = (level: number): Color => ({ r: level, g: level, b: level, a: 1 })
// Recorded in Figma desktop 126: a page made in the dark theme is #1E1E1E, in the light one #F5F5F5.
const dark = gray(0x1e / 255)
const light = gray(0.96)
const red: Color = { r: 1, g: 0, b: 0, a: 1 }
/** As a real file had it: a color that single precision holds exactly. */
const navy: Color = {
  r: Math.fround(7 / 255),
  g: Math.fround(35 / 255),
  b: Math.fround(90 / 255),
  a: 1
}

/** A document from a file older than page paints, which has only a color for its page. */
function oldFile(): SceneGraph {
  const graph = new SceneGraph()
  const [{ id, source }] = graph.getPages()
  const rawNodeFields = { ...source.fig.rawNodeFields, backgroundColor: { ...navy } }
  graph.setNodeFieldsRaw(id, { source: { ...source, fig: { ...source.fig, rawNodeFields } } })
  return graph
}

const reopened = async (graph: SceneGraph): Promise<SceneGraph> => {
  const bytes = await exportFigFile(graph)
  return parseFigFile(bytes.slice().buffer)
}
const paintsOf = (graph: SceneGraph) => new FigmaAPI(graph).currentPage.backgrounds

const open: Editor[] = []
afterEach(() => {
  for (const editor of open.splice(0)) editor.dispose()
})

function editorOf(graph: SceneGraph, theme: 'light' | 'dark' = 'light'): Editor {
  const state = createDefaultEditorState(graph.getPages()[0].id)
  state.theme = theme
  const editor = createEditor({ graph, state })
  open.push(editor)
  return editor
}

describe('the color behind a page', () => {
  test('is the one of the document on screen', () => {
    const editor = editorOf(oldFile())
    const colors = [new SceneGraph(), oldFile()].map((graph) => {
      editor.replaceGraph(graph)
      return editor.state.pageColor
    })
    expect(colors).toEqual([light, navy])
  })

  test('is read from its paints each time, while the view is where it was left', async () => {
    const editor = editorOf(oldFile())
    const { graph, state } = editor
    const [first] = graph.getPages()
    const script = new FigmaAPI(graph)
    state.panX = 42
    await editor.switchPage(graph.addPage('Second').id)
    editor.setPageColor(red)
    const paint = (color: Color, opacity: number, visible = true) => {
      script.currentPage.backgrounds = [{ type: 'SOLID', color, opacity, visible }]
    }
    paint({ ...navy, a: 0.5 }, 0.5)
    expect(state.pageColor).toEqual(red)

    await editor.switchPage(first.id)
    expect([state.panX, state.pageColor]).toEqual([42, { ...navy, a: 0.25 }])
    paint(red, 1, false)
    expect(state.pageColor).toEqual(light)
    paint(red, 1)
    expect(state.pageColor).toEqual(red)
    script.currentPage.backgrounds = []
    expect(state.pageColor).toEqual(light)
  })

  test('comes back from a .fig file, old or edited, and only an edit writes paints', async () => {
    const editor = editorOf(await reopened(oldFile()))
    const fields = () => editor.graph.getPages()[0].source.fig.rawNodeFields
    expect(fields().backgroundPaints).toBeUndefined()
    expect([editor.state.pageColor, paintsOf(editor.graph)[0]?.color]).toEqual([navy, navy])

    const color = { ...red, a: 0.5 }
    editor.setPageColor(color)
    color.r = 0
    for (const graph of [editor.graph, await reopened(editor.graph)]) {
      editor.replaceGraph(graph)
      const half = { ...red, a: 0.5 }
      expect([editor.state.pageColor, paintsOf(graph)[0]?.color]).toEqual([half, half])
    }
  })
})

describe('a new page takes the color of the theme it is made in', () => {
  test('in a new document and those added to it, but not one opened from a file', async () => {
    const editor = editorOf(new SceneGraph(), 'dark')
    const colors = [editor.state.pageColor]
    for (const theme of ['dark', 'light'] as const) {
      editor.state.theme = theme
      await editor.switchPage(editor.addPage())
      colors.push(editor.state.pageColor)
    }
    expect(colors).toEqual([dark, dark, light])
    expect(editorOf(oldFile(), 'dark').state.pageColor).toEqual(navy)
  })

  test('made by a script', () => {
    const script = new FigmaAPI(new SceneGraph())
    script.theme = 'dark'
    expect(script.createPage().backgrounds[0]?.color).toEqual(dark)
  })
})
