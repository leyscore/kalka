import { beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { readFile } from 'node:fs/promises'

import { bufferOf } from '#core-tests/helpers/fig/file'
import { readFixtureArrayBuffer } from '#core-tests/helpers/fig/fixtures'
import { corePackagePath } from '#core-tests/helpers/paths'
import { add, box } from '#core-tests/helpers/sketch'
import { HEAVY_TEST_TIMEOUT_MS } from '#core-tests/helpers/test-utils'

import { exportFigFile, parseFigFile } from '@kalka/core/io'
import { fontManager } from '@kalka/core/text'
import { parseFigBuffer } from '@kalka/fig'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { named, reopen } from './reopen'

setDefaultTimeout(HEAVY_TEST_TIMEOUT_MS)

/** The outline that each drawn letter of a file points at. Letters can share one. */
function letterOutlines(file: ArrayBuffer): number[] {
  return parseFigBuffer(file).nodeChanges.flatMap(({ type, derivedTextData }) =>
    type === 'TEXT'
      ? (derivedTextData?.glyphs ?? []).flatMap(({ commandsBlob }) => commandsBlob ?? [])
      : []
  )
}

test('a file made in Figma keeps the outlines of its letters', async () => {
  const file = readFixtureArrayBuffer('gold-preview.fig')
  const before = letterOutlines(file)
  const after = letterOutlines(bufferOf(await exportFigFile(await parseFigFile(file.slice(0)))))

  expect(before).not.toBeEmpty()
  expect(after).toHaveLength(before.length)
  expect(new Set(after).size).toBeLessThanOrEqual(new Set(before).size)
})

describe('text drawn in Inter', () => {
  const inter: Partial<SceneNode> = { fontFamily: 'Inter', fontWeight: 400 }

  beforeAll(async () => {
    const path = corePackagePath('assets', 'Inter-Regular.ttf')
    fontManager.markLoaded('Inter', 'Regular', bufferOf(await readFile(path)))
  })

  test('has one outline for every letter that is the same', async () => {
    const graph = new SceneGraph()
    for (let row = 0; row < 100; row++) {
      const label = { ...inter, ...box(0, row * 20, 80, 20), fontSize: 14, text: 'Hello' }
      add(graph, 'TEXT', `Row ${row}`, label)
    }
    const outlines = letterOutlines(bufferOf(await exportFigFile(graph)))
    expect(outlines).toHaveLength(100 * 'Hello'.length)
    expect(new Set(outlines).size).toBeLessThanOrEqual(new Set('Hello').size)
  })

  // Every save measures the text again, which must not find it a little too wide or narrow.
  test('is on as many lines each time it is opened again', async () => {
    const graph = new SceneGraph()
    const card = add(graph, 'FRAME', 'Card', {
      ...box(0, 0, 260, 52),
      layoutMode: 'VERTICAL',
      paddingTop: 10,
      paddingRight: 10,
      paddingBottom: 10,
      paddingLeft: 10
    })
    const wrapped: Partial<SceneNode> = {
      ...inter,
      ...box(0, 0, 230, 32),
      fontSize: 13,
      lineHeight: 16,
      textAutoResize: 'HEIGHT',
      text: 'These words are too many for one line, so some go on the next.'
    }
    add(graph, 'TEXT', 'Message', wrapped, card)

    let document = graph
    for (const _time of ['first', 'second']) {
      document = await reopen(document)
      const letters = named(document, 'Message').derivedTextGlyphs ?? []
      expect(new Set(letters.map(({ y }) => y)).size).toBe(2)
      expect(Math.max(...letters.map(({ x }) => x))).toBeLessThan(230)
    }
  })
})
