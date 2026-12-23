import { describe, expect, setDefaultTimeout, test } from 'bun:test'

import { bufferOf } from '#core-tests/helpers/fig/file'
import { unzipSync, zipSync } from 'fflate'

import { createEditor } from '@kalka/core/editor'
import { FigmaAPI } from '@kalka/core/figma-api'
import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { populateFigPage } from '@kalka/core/io/formats/fig'
import { ALL_TOOLS } from '@kalka/core/tools'
import type { SceneGraph } from '@kalka/scene-graph'

import { releaseFigArchive } from '#core/kiwi/fig/session/archive'

import { named, reopen } from './reopen'

setDefaultTimeout(60_000)

const CODE_FILE = 'kalka/pages.json'

const PAGE = `<style>.card:hover { color: red } @media (max-width: 600px) { .card { padding: 4px } }</style>
<main class="page"><!-- top --><section class="card" style="display: grid; gap: 8px">
<h2>Oat</h2><p>Open <b>daily</b></p>
<svg width="20" height="20"><circle cx="10" cy="10" r="8"/></svg>
<kalka-instance component="Button" style="width: 100%"></kalka-instance></section></main>`

const run = async (graph: SceneGraph, name: string, input: Record<string, unknown>) => {
  const tool = ALL_TOOLS.find((candidate) => candidate.name === name)
  if (!tool) throw new Error(`No tool "${name}"`)
  return tool.execute(new FigmaAPI(graph), input)
}

/** The page that uses the component, which has code too. */
const screenOf = (graph: SceneGraph) =>
  graph.nodesSetting('written').find(({ written }) => written?.html.includes('class="card"'))

/** A document with a component, a page written as HTML that uses it, and a plain page. */
async function drawPage() {
  const { graph } = createEditor()
  const [first] = graph.getPages()
  const last = () => graph.getChildren(first.id).at(-1)?.id ?? ''
  await run(graph, 'write_html', { html: '<a style="padding: 12px"><span>Buy</span></a>' })
  await run(graph, 'create_component', { id: last() })
  graph.updateNode(last(), { name: 'Button' })
  await run(graph, 'write_html', { html: PAGE })
  graph.createNode('RECTANGLE', graph.addPage('Plain').id, { name: 'Box', width: 10, height: 10 })
  return graph
}

/** The code of the page, and the element of each of its layers, from the outside in. */
function codeOf(graph: SceneGraph) {
  const page = screenOf(graph)
  const layers = page ? graph.flattenTree(page.id).map(({ node }) => node) : []
  return {
    written: page?.written,
    elements: layers.map(({ type, writtenElement }) => [type, writtenElement])
  }
}

const entriesOf = (file: Uint8Array) => Object.keys(unzipSync(file))
const open = (file: Uint8Array) => parseFigFile(bufferOf(file), { populate: 'first-page' })

describe('a page written as HTML, in a .fig', () => {
  test('keeps its code and what each layer stands for', async () => {
    const graph = await drawPage()
    const saved = codeOf(graph)
    expect(saved.elements.some(([type]) => type === 'INSTANCE')).toBe(true)
    expect(saved.elements.length).toBeGreaterThan(7)
    const opened = await reopen(graph)
    expect(codeOf(opened)).toEqual(saved)
    expect(codeOf(await reopen(opened))).toEqual(saved)
  })

  test('keeps an edit made after it was opened, written into the file or whole', async () => {
    const file = await exportFigFile(await drawPage())
    for (const isWhole of [false, true]) {
      const graph = await open(file)
      const page = screenOf(graph)
      if (!page?.written) throw new Error('No code')
      const html = page.written.html.replace('color: red', 'color: blue')
      graph.updateNode(page.id, { written: { ...page.written, html } })
      if (isWhole) releaseFigArchive(graph)
      const again = await open(await exportFigFile(graph))
      expect(codeOf(again).written?.html).toBe(html)
      expect(codeOf(again).elements).toEqual(codeOf(graph).elements)
    }
  })

  test('keeps its code while it is on a page nobody opened, and loses it when it goes', async () => {
    const graph = await drawPage()
    const saved = codeOf(graph)
    const [first, plain] = graph.getPages()
    graph.reorderChild(plain.id, graph.rootId, 0)
    const file = await exportFigFile(graph)

    const opened = await open(file)
    expect(codeOf(opened).written).toBeUndefined()
    opened.updateNode(named(opened, 'Box').id, { width: 20 })
    const edited = await exportFigFile(opened)
    const again = await parseFigFile(bufferOf(edited), { populate: 'all' })
    expect(named(again, 'Box').width).toBe(20)
    expect(codeOf(again)).toEqual(saved)

    const emptied = await open(file)
    populateFigPage(emptied, first.id)
    emptied.deleteNode(screenOf(emptied)?.id ?? '')
    const left = await parseFigFile(bufferOf(await exportFigFile(emptied)), { populate: 'all' })
    expect([...left.nodesSetting('written')].map(({ name }) => name)).toEqual(['Button'])
  })

  test('follows an edit made to its component before it was read', async () => {
    const drawn = await drawPage()
    const screens = drawn.addPage('Screens').id
    drawn.reparentNode(screenOf(drawn)?.id ?? '', screens)
    const file = await exportFigFile(drawn)

    const graph = await open(file)
    const editor = createEditor({ graph })
    const button = named(graph, 'Button', 'COMPONENT')
    const label = graph.flattenTree(button.id).find(({ node }) => node.type === 'TEXT')?.node
    editor.updateNodeWithUndo(label?.id ?? '', { text: 'Order' }, 'Text')
    // Nobody has opened the page of the screen when the file is saved, nor before that.
    const saved = await parseFigFile(bufferOf(await exportFigFile(graph)), { populate: 'all' })
    populateFigPage(graph, screens)
    for (const read of [graph, saved]) {
      expect(codeOf(read).written?.html).toContain('>Order</span>')
      expect(codeOf(read).elements).toEqual(codeOf(drawn).elements)
    }
  })

  test('is drawn from its layers once another app changed them', async () => {
    const graph = await drawPage()
    const file = await exportFigFile(graph)
    const opened = await open(file)
    opened.updateNode(named(opened, 'Oat').id, { opacity: 0.5 })
    const changed = await exportFigFile(opened)
    // As Figma or an older Kalka would leave it, had it kept a file it does not know.
    const entries = { ...unzipSync(changed), [CODE_FILE]: unzipSync(file)[CODE_FILE] }
    const foreign = await open(zipSync(entries, { level: 0 }))
    expect(codeOf(foreign).written).toBeUndefined()
    expect(named(foreign, 'Oat').opacity).toBe(0.5)
    // Saving it again must not bring the old code back.
    foreign.updateNode(named(foreign, 'Oat').id, { opacity: 0.6 })
    expect(entriesOf(await exportFigFile(foreign))).not.toContain(CODE_FILE)
  })

  test('opens without its code when that cannot be read', async () => {
    const entries = unzipSync(await exportFigFile(await drawPage()))
    entries[CODE_FILE] = new TextEncoder().encode('{"records":')
    expect(codeOf(await open(zipSync(entries, { level: 0 }))).written).toBeUndefined()
  })

  test('adds nothing to a document that has none', async () => {
    const { graph } = createEditor()
    graph.createNode('RECTANGLE', graph.getPages()[0].id, { name: 'Box' })
    const file = await exportFigFile(graph)
    expect(entriesOf(file).toSorted()).toEqual(['canvas.fig', 'meta.json', 'thumbnail.png'])
  })
})
