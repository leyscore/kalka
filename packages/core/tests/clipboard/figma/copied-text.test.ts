import { beforeAll, describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { firstPageId } from '#core-tests/helpers/scene'
import { loadInter } from '#core-tests/helpers/text'

import { buildFigmaClipboardHTML, parseFigmaClipboard } from '@kalka/core'
import { initCodec, type NodeChange } from '@kalka/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@kalka/scene-graph'

beforeAll(async () => {
  await initCodec()
  await loadInter()
})

/** The text records Figma reads when these texts are copied. */
async function copied(...texts: Partial<SceneNode>[]): Promise<NodeChange[]> {
  const graph = new SceneGraph()
  const pageId = firstPageId(graph)
  const layers = texts.map((text) =>
    graph.createNode('TEXT', pageId, {
      fontFamily: 'Inter',
      fontSize: 16,
      width: 200,
      height: 24,
      ...text
    })
  )
  const html = expectDefined(await buildFigmaClipboardHTML(layers, graph))
  const { nodes } = expectDefined(await parseFigmaClipboard(html))
  return nodes.filter(({ type }) => type === 'TEXT')
}

describe('text copied to Figma', () => {
  test('can be edited there, with the defaults of a text Figma made', async () => {
    const [text] = await copied({ text: 'Hello' })
    expect(text).toMatchObject({
      textUserLayoutVersion: 4,
      textExplicitLayoutVersion: 1,
      textBidiVersion: 1,
      lineHeight: { value: 100, units: 'PERCENT' },
      letterSpacing: { value: 0, units: 'PIXELS' },
      fontVariantCommonLigatures: true,
      fontVariantContextualLigatures: true,
      textDecorationSkipInk: true,
      emojiImageSet: 'APPLE'
    })
  })

  test('keeps the way its box follows it, so Figma can set it in its own font', async () => {
    const ways = ['WIDTH_AND_HEIGHT', 'HEIGHT', 'NONE'] as const
    const texts = await copied(
      ...ways.map((textAutoResize) => ({ text: 'Get started', textAutoResize }))
    )
    expect(texts.map(({ textAutoResize }) => textAutoResize)).toEqual([...ways])
  })

  test('is laid out by Kalka, a place for each character', async () => {
    const [{ derivedTextData: layout }] = await copied({ text: 'Hello' })
    expect(layout?.glyphs).toHaveLength(5)
    expect(layout?.glyphs?.every(({ commandsBlob }) => commandsBlob !== undefined)).toBe(true)
    expect(layout?.baselines).toHaveLength(1)
    expect(layout?.logicalIndexToCharacterOffsetMap).toHaveLength(5)
    expect(layout?.derivedLines).toEqual([{ directionality: 'LTR' }])
  })

  test('has no letter shapes for the styles whose font is not loaded', async () => {
    const [{ derivedTextData: layout }] = await copied({
      text: 'Hello World',
      styleRuns: [
        { start: 0, length: 5, style: { fontWeight: 700 } },
        { start: 5, length: 6, style: { italic: true } }
      ]
    })
    expect(layout?.glyphs?.length).toBeGreaterThan(0)
    expect(layout?.glyphs?.filter(({ commandsBlob }) => commandsBlob !== undefined)).toEqual([])
    expect(layout?.logicalIndexToCharacterOffsetMap).toHaveLength(11)
  })

  test('in a font Kalka does not have, is still laid out in its box', async () => {
    const [text] = await copied({
      text: 'Analytics Overview',
      fontFamily: 'No Such Font',
      fontWeight: 700,
      fontSize: 56,
      lineHeight: 67,
      width: 552,
      height: 70,
      textAutoResize: 'HEIGHT'
    })
    const layout = expectDefined(text.derivedTextData)

    expect(text.textAutoResize).toBe('HEIGHT')
    expect(layout.layoutSize).toEqual({ x: 552, y: 70 })
    expect(layout.glyphs).toHaveLength(18)
    expect(layout.glyphs?.filter(({ commandsBlob }) => commandsBlob !== undefined)).toEqual([])
    expect(layout.baselines).toEqual([expect.objectContaining({ lineHeight: 67 })])
    expect(layout.baselines?.[0].width).toBeLessThanOrEqual(552)
  })
})
