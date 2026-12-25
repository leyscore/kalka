import { beforeAll, describe, expect, test } from 'bun:test'

import { loadInter } from '#core-tests/helpers/text'

import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

import { withFigExportRuntime } from '#core/canvas/text/shape'
import { getCanvasKit } from '#core/canvaskit'
import { fontManager } from '#core/text/font/manager'
import { getGlyphOutlineMetricsSync } from '#core/text/opentype'

const FAMILY = 'Lettering'
const WIDTH = 200
const LINE = 18
const LONG = 'These words are too many to stay together on one line.'

beforeAll(() => loadInter(FAMILY))

/** The glyphs and lines that a `.fig` file saves for a text. */
async function saved(text: string, props: Partial<SceneNode> = {}) {
  const graph = new SceneGraph()
  const layer = graph.createNode('TEXT', graph.getPages()[0].id, {
    text,
    fontFamily: FAMILY,
    fontSize: 14,
    lineHeight: LINE,
    width: WIDTH,
    height: 2 * LINE,
    textAutoResize: 'HEIGHT',
    ...props
  })
  return withFigExportRuntime(graph, await getCanvasKit(), async (runtime) =>
    runtime.shapeText(layer)
  )
}

async function shaped(...text: Parameters<typeof saved>) {
  const result = await saved(...text)
  if (!result) throw new Error('Nothing is saved for this text')
  return result
}

test('a renderer that closes while a file is written takes no glyphs away', async () => {
  const ck = await getCanvasKit()
  const graph = new SceneGraph()
  const layer = graph.createNode('TEXT', graph.getPages()[0].id, {
    text: 'Halfway',
    fontFamily: FAMILY,
    width: WIDTH
  })
  const ofRenderer = ck.TypefaceFontProvider.Make()
  fontManager.attachProvider(ck, ofRenderer)

  await withFigExportRuntime(graph, ck, async ({ shapeText }) => {
    const before = shapeText(layer)
    fontManager.detachProvider(ofRenderer)
    ofRenderer.delete()

    expect(before?.glyphs).toHaveLength('Halfway'.length)
    expect(shapeText(layer)).toEqual(before)
  })
  expect(fontManager.providerFor(ck)).toBeNull()
})

describe('what a file saves of a text', () => {
  test('is in lines no wider than its box, one under the other', async () => {
    const { baselines, glyphs, logicalIndexToCharacterOffsetMap: offsets } = await shaped(LONG)
    const [upper, lower, ...others] = baselines

    expect(others).toEqual([])
    expect(lower.position.y).toBe(upper.position.y + LINE)
    expect(lower.firstCharacter).toBe(upper.endCharacter)
    // A line that ends on a space may go a little past the edge.
    expect(Math.max(...glyphs.map(({ x, advance }) => x + advance))).toBeLessThanOrEqual(
      WIDTH + 0.5
    )
    expect(new Set(glyphs.map(({ y }) => y))).toEqual(new Set([upper.position.y, lower.position.y]))
    // Each letter has a place along its line, which starts over with the second one.
    expect(offsets).toHaveLength(LONG.length)
    expect(offsets[lower.firstCharacter]).toBe(0)
  })

  test('is in the middle of its box when the text is', async () => {
    const height = 5 * LINE
    const middle = { textAlignHorizontal: 'CENTER', textAlignVertical: 'CENTER' } as const
    const atTop = (await shaped('Halfway', { height })).baselines[0]
    const { baselines, glyphs } = await shaped('Halfway', { height, ...middle })
    const [{ position, width }] = baselines

    expect(position.x + width / 2).toBeCloseTo(WIDTH / 2, 1)
    expect(glyphs[0].x).toBeCloseTo(position.x, 3)
    expect(position.y).toBe(atTop.position.y + 2 * LINE)
  })

  test('is the glyph that the font has for letters together, such as an arrow', async () => {
    const { glyphs, logicalIndexToCharacterOffsetMap: offsets } = await shaped('x->y')
    const [, arrow, ...others] = glyphs
    const [dash] =
      getGlyphOutlineMetricsSync('-', { family: FAMILY, style: 'Regular', size: 14 }) ?? []

    expect(others).toHaveLength(1)
    expect(arrow.firstCharacter).toBe(1)
    expect(arrow.commands).toBeArray()
    expect(dash.commands).toBeArray()
    expect(arrow.commands).not.toEqual(dash.commands)
    // The second letter it stands for is where it is.
    expect(offsets[2]).toBe(arrow.x)
  })

  test.each<[string, Partial<SceneNode>]>([
    ['a font that is not there', { fontFamily: 'Nowhere Sans' }],
    ['an underline from line to line', { textDecoration: 'UNDERLINE' }]
  ])('is only where its letters are with %s', async (_, props) => {
    const { baselines, glyphs } = await shaped(LONG, props)
    expect(baselines.length).toBeGreaterThan(1)
    expect(glyphs).not.toBeEmpty()
    expect(glyphs.filter(({ commands }) => commands !== null)).toEqual([])
  })

  test('is nothing when the text is cut short', async () => {
    expect(await saved(LONG, { textTruncation: 'ENDING' })).toBeNull()
  })
})
