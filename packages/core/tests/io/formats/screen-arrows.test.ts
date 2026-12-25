import { beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'

import { exportFigFile, initCodec, parseFigFile, renderNodesToHTML, SceneGraph } from '@kalka/core'
import { linkedWith, screenArrowChanges, screenArrows } from '@kalka/scene-graph'

import { readKalkaFolder, writeKalkaFolder } from '#core/io/formats/kalka'

setDefaultTimeout(30_000)

/** The label, which no exported file may have. */
const LABEL = 'Go to the sign-in page'

/** A site of two pages, with or without the arrow between them. */
function site(isLinked: boolean) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const screens = ['Home', 'Login'].map((name, index) => {
    const frame = graph.createNode('FRAME', page, { name, x: index * 600, width: 400, height: 300 })
    graph.createNode('RECTANGLE', frame.id, { name: 'Box', width: 50, height: 50 })
    return frame.id
  })
  const [from, to] = screens
  const arrows = isLinked ? linkedWith([], { from, to, label: LABEL }) : []
  graph.updateNode(page, screenArrowChanges(graph, page, arrows))
  return { graph, screens }
}

/** The arrows of a document's first page, by the names of their screens. */
function arrowsOf(graph: SceneGraph) {
  return screenArrows(graph, graph.getPages()[0].id).map(({ from, to, label }) => [
    graph.getNode(from)?.name,
    label,
    graph.getNode(to)?.name
  ])
}

describe('arrows between screens in files', () => {
  beforeAll(() => {
    initCodec()
  })

  test('are there again when a .fig is opened', async () => {
    const saved = await exportFigFile(site(true).graph)
    expect(arrowsOf(await parseFigFile(saved.buffer as ArrayBuffer))).toEqual([
      ['Home', LABEL, 'Login']
    ])
  })

  test('are there again when a Kalka folder is opened, and never in its HTML', async () => {
    const files = await writeKalkaFolder(site(true).graph)
    const read = readKalkaFolder(new Map(files.map((file) => [file.path, file.content])))
    expect(arrowsOf(read)).toEqual([['Home', LABEL, 'Login']])

    const decoder = new TextDecoder()
    const textOf = (content: string | Uint8Array) =>
      typeof content === 'string' ? content : decoder.decode(content)
    const pages = files.filter(({ path }) => /\.(html|css)$/.test(path))
    expect(pages.length).toBeGreaterThan(0)
    for (const { content } of pages) expect(textOf(content)).not.toContain(LABEL)
  })

  test('leave exported HTML exactly as it is without them', async () => {
    const [linked, plain] = [site(true), site(false)]
    const linkedPage = await renderNodesToHTML(linked.graph, linked.screens, { html: 'standalone' })
    const plainPage = await renderNodesToHTML(plain.graph, plain.screens, { html: 'standalone' })
    expect(linkedPage.html).toBe(plainPage.html)
    expect(linkedPage.assets).toEqual(plainPage.assets)
  })
})
