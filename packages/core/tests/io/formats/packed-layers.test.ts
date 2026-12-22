import { beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { omit } from 'es-toolkit'
import { unzipSync } from 'fflate'

import type { SceneGraph } from '@kalka/scene-graph'

import { FIXTURES } from '#core-tests/helpers/paths'

import { exportFigFile, parseFigFile } from '#core/io/formats/fig'
import { readKalkaFolder, writeKalkaFolder } from '#core/io/formats/kalka'
import { initCodec } from '#core/kiwi'

setDefaultTimeout(120_000)

const FIGS = ['gold-preview', 'circle-text', 'slots', 'variable-override-precedence']

beforeAll(async () => {
  await initCodec()
})

function open(bytes: Uint8Array): Promise<SceneGraph> {
  return parseFigFile(new Uint8Array(bytes).buffer, { populate: 'all' })
}

/** Moves every layer no one holds into the engine's memory. */
function pack(graph: SceneGraph): SceneGraph {
  graph.enableNodePacking()
  // The first round only leaves the layers alone; the next packs them.
  for (let round = 0; round < 2; round++) while (graph.packIdleNodes(10_000));
  Bun.gc(true)
  if (!graph.packsIdleNodes) throw new Error('The layers were not packed')
  return graph
}

/** An edit in a layer of the first page that holds others. */
function edit(graph: SceneGraph): void {
  const layer = graph.getChildren(graph.getPages()[0].id).find((child) => child.childIds.length > 0)
  if (layer) graph.updateNode(layer.id, { name: 'Edited', x: layer.x + 7 })
}

/** A saved `.fig` file's parts, but the one that says when it was saved. */
const parts = (file: Uint8Array) => omit(unzipSync(file), ['meta.json'])

describe('a document whose layers are packed saves as any other', () => {
  for (const name of FIGS) {
    const bytes = readFileSync(join(FIXTURES, `${name}.fig`))

    test(`${name} as a Kalka folder`, async () => {
      const graph = await open(bytes)
      const packed = pack(await open(bytes))
      const files = await writeKalkaFolder(graph)
      expect(await writeKalkaFolder(packed)).toEqual(files)
      edit(graph)
      edit(pack(packed))
      const edited = await writeKalkaFolder(graph)
      expect(await writeKalkaFolder(packed)).toEqual(edited)
      const read = readKalkaFolder(new Map(edited.map((file) => [file.path, file.content])))
      expect(await writeKalkaFolder(pack(read))).toEqual(edited)
    })

    test(`${name} as a .fig file`, async () => {
      const graph = await open(bytes)
      const packed = pack(await open(bytes))
      edit(graph)
      edit(packed)
      const file = await exportFigFile(graph)
      expect(parts(await exportFigFile(packed))).toEqual(parts(file))
      const again = await exportFigFile(await open(file))
      expect(parts(await exportFigFile(pack(await open(file))))).toEqual(parts(again))
    })
  }
})
