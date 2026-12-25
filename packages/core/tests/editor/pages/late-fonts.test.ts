import { expect, test } from 'bun:test'

import { createEditor } from '@kalka/core/editor'
import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { installLayoutEngine } from '@kalka/core/layout'
import { SceneGraph } from '@kalka/scene-graph'

import { LAYER_STEP_NODES } from '#core/kiwi/fig/session/reader'

/** Writing and reading the large document takes a few seconds on a slow machine. */
const LARGE_DOCUMENT_MS = 30_000

/** A page of about three steps of layers, opened with its first artboards, whose font is late. */
async function opening(presentsPages: boolean) {
  const written = new SceneGraph()
  const [page] = written.getPages()
  const inFrame = 200
  for (let index = 0; index * inFrame < LAYER_STEP_NODES * 3; index++) {
    const frame = written.createNode('FRAME', page.id, { name: `Frame ${index}` })
    written.createNode('TEXT', frame.id, { text: 'Late', fontFamily: 'Late' })
    for (let box = 0; box < inFrame; box++) written.createNode('RECTANGLE', frame.id)
  }
  const bytes = await exportFigFile(written)
  const graph = await parseFigFile(bytes.slice().buffer, { populate: 'first-layers' })
  const late = Promise.withResolvers<null>()
  const editor = createEditor({
    graph,
    skipInitialGraphSetup: true,
    loadFont: () => late.promise
  })
  const uninstall = installLayoutEngine({
    layout: () => false,
    presentsPages: () => presentsPages
  })
  const pageId = graph.getPages()[0].id
  const artboards = () => graph.getChildren(pageId).length
  return { editor, pageId, artboards, late, uninstall, all: written.getChildren(page.id).length }
}

test(
  'a large page shows on a canvas, and goes on loading, before its fonts are there',
  async () => {
    const { editor, pageId, artboards, late, uninstall, all } = await opening(true)
    try {
      const ready = await editor.preparePage(pageId, { partial: true })
      expect(ready).toMatchObject({ pageId })
      expect(artboards()).toBeLessThan(all)

      let isWhole = false
      const streaming = editor.streamPageLayers(pageId).then(() => (isWhole = true))
      while (artboards() < all) await Bun.sleep(5)
      expect(isWhole).toBe(false)
      late.resolve(null)
      await streaming
    } finally {
      uninstall()
    }
  },
  LARGE_DOCUMENT_MS
)

test(
  'a large page that is laid out beforehand waits for its fonts',
  async () => {
    const { editor, pageId, late, uninstall } = await opening(false)
    try {
      let isReady = false
      const preparing = editor
        .preparePage(pageId, { partial: true })
        .then(() => (isReady = true))
      await Bun.sleep(600)
      expect(isReady).toBe(false)
      late.resolve(null)
      await preparing
    } finally {
      uninstall()
    }
  },
  LARGE_DOCUMENT_MS
)
