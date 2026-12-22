import { describe, expect, test } from 'bun:test'

import { unzipSync, zipSync, type Zippable } from 'fflate'

import { recordInstanceOverride, SceneGraph, type Effect } from '@kalka/scene-graph'

import { exportFigFile, parseFigFile } from '#core/io/formats/fig'
import {
  keepUnchangedKalkaFiles,
  readKalkaFolder,
  writeKalkaFolder,
  type KalkaFile
} from '#core/io/formats/kalka'

import { named, reopen } from './reopen'

const BLACK = { r: 0, g: 0, b: 0, a: 1 }

function effect(type: Effect['type'], radius: number, more: Partial<Effect> = {}): Effect {
  return { type, radius, color: BLACK, offset: { x: 0, y: 0 }, spread: 0, visible: true, ...more }
}

/** A document with each kind of blur, beside a shadow, and one an instance changes. */
function blurredDocument(): SceneGraph {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const box = (name: string, parent: string, effects: Effect[]) =>
    graph.createNode('RECTANGLE', parent, { name, width: 100, height: 80, effects })
  box('Mixed', page, [effect('DROP_SHADOW', 9), effect('LAYER_BLUR', 8)])
  box('Behind', page, [effect('BACKGROUND_BLUR', 12)])
  box('Ramp', page, [effect('LAYER_BLUR', 10, { blurType: 'PROGRESSIVE', startRadius: 3 })])
  box('Glass', page, [effect('GLASS', 6, { refraction: 0.5, depth: 10 })])
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 200, height: 200 })
  box('Halo', card.id, [effect('LAYER_BLUR', 4)])
  const instance = graph.createInstance(card.id, page)
  if (!instance) throw new Error('No instance')
  const [halo] = graph.getChildren(instance.id)
  graph.updateNode(halo.id, { effects: [effect('LAYER_BLUR', 20)] })
  recordInstanceOverride(graph, halo.id, ['effects'])
  return graph
}

/** The radii of each layer with effects, the last two those of the component and the instance. */
function radii(graph: SceneGraph): number[][] {
  const halos = (['COMPONENT', 'INSTANCE'] as const).flatMap((type) =>
    graph.getChildren(named(graph, 'Card', type).id)
  )
  const layers = ['Mixed', 'Behind', 'Ramp', 'Glass'].map((name) => named(graph, name))
  return [...layers, ...halos].map(({ effects }) =>
    effects.flatMap(({ radius, startRadius }) =>
      startRadius === undefined ? [radius] : [startRadius, radius]
    )
  )
}

const SAVED = [[9, 8], [12], [3, 10], [6], [4], [20]]
const KEPT_LOOK = [[9, 16], [24], [6, 20], [12], [8], [40]]

/** The file as Kalka 0.2.4 packed it, or, with other options, as another program does. */
function packedAgain(file: Uint8Array, options: { os?: number } = {}): Uint8Array {
  const entries: Zippable = {}
  for (const [name, data] of Object.entries(unzipSync(file)))
    entries[name] = [data, { level: 0, ...options }]
  return zipSync(entries)
}

const open = (file: Uint8Array) => parseFigFile(file.slice().buffer, { populate: 'all' })

describe('blurs of a .fig', () => {
  test('keep their radius in a file of this version, and in one that Figma packed', async () => {
    const file = await exportFigFile(blurredDocument())
    expect(radii(await open(file))).toEqual(SAVED)
    expect(radii(await open(packedAgain(file, { os: 3 })))).toEqual(SAVED)
  })

  test('keep their look in a file of an older Kalka, once, however it is saved again', async () => {
    const older = packedAgain(await exportFigFile(blurredDocument()))
    const graph = await open(older)
    expect(radii(graph)).toEqual(KEPT_LOOK)
    expect(radii(await reopen(graph))).toEqual(KEPT_LOOK)
    const renamed = await exportFigFile(graph, { documentName: 'Another name' })
    expect(radii(await open(renamed))).toEqual(KEPT_LOOK)

    // An edit elsewhere copies the other records from the older file.
    graph.updateNode(named(graph, 'Behind').id, { opacity: 0.5 })
    const edited = await reopen(graph)
    expect(radii(edited)).toEqual(KEPT_LOOK)
    expect(radii(await reopen(edited))).toEqual(KEPT_LOOK)
  })
})

describe('blurs of a Kalka folder', () => {
  const PROJECT = 'project.json'
  const asMap = (files: readonly KalkaFile[]) =>
    new Map(files.map(({ path, content }) => [path, content]))

  /**
   * The folder Kalka 0.2.4 saved: props with half the radius of what the CSS beside them draws,
   * and nothing in `project.json` about it.
   */
  async function olderFolder(): Promise<Map<string, Uint8Array>> {
    const files = asMap(await writeKalkaFolder(blurredDocument()))
    const project = JSON.parse(new TextDecoder().decode(files.get(PROJECT)))
    expect(project.settings.blurRadius).toBe('figma')
    delete project.settings.blurRadius
    return files.set(PROJECT, new TextEncoder().encode(JSON.stringify(project)))
  }
  /** The blurs CSS cannot give back, which are in props. */
  const inProps = (graph: SceneGraph) => [radii(graph)[2], radii(graph)[3]]

  test('keep their radius in one of this version', async () => {
    const files = asMap(await writeKalkaFolder(blurredDocument()))
    expect(radii(readKalkaFolder(files))).toEqual(SAVED)
  })

  test('keep their look in one of an older Kalka, once, when it is saved over itself', async () => {
    const files = await olderFolder()
    const graph = readKalkaFolder(files)
    expect(inProps(graph)).toEqual([KEPT_LOOK[2], KEPT_LOOK[3]])
    const saved = keepUnchangedKalkaFiles(graph, await writeKalkaFolder(graph), files)
    expect(inProps(readKalkaFolder(asMap(saved)))).toEqual([KEPT_LOOK[2], KEPT_LOOK[3]])
  })
})
