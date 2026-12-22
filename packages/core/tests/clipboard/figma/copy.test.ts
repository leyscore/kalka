import { beforeAll, describe, expect, test } from 'bun:test'

import { expectDefined } from '#core-tests/helpers/assert'
import { FIXTURES } from '#core-tests/helpers/paths'

import {
  buildFigmaClipboardHTML,
  FigmaAPI,
  fontManager,
  importClipboardNodes,
  initCodec,
  parseFigmaClipboard
} from '@kalka/core'
import { type Fill, SceneGraph, type SceneNode } from '@kalka/scene-graph'

const NO_OUTLINE = expect.not.objectContaining({ commandsBlob: expect.anything() })

beforeAll(async () => {
  await initCodec()
  const inter = await fontManager.fetchBundledFont('/Inter-Regular.ttf')
  fontManager.markLoaded('Inter', 'Regular', expectDefined(inter, 'bundled Inter font'))
})

/** A document whose layers can be copied, as Figma would then read them. */
class Desk {
  readonly graph = new SceneGraph()
  readonly page = this.graph.getPages()[0].id

  add(type: SceneNode['type'], changes: Partial<SceneNode> = {}, inside = this.page) {
    return this.graph.createNode(type, inside, changes)
  }

  text(text: string, changes: Partial<SceneNode> = {}, inside = this.page) {
    const look = { fontFamily: 'Inter', fontWeight: 400, fontSize: 16, width: 200, height: 24 }
    return this.add('TEXT', { name: text, text, ...look, ...changes }, inside)
  }

  async copy(...layers: SceneNode[]) {
    const html = expectDefined(await buildFigmaClipboardHTML(layers, this.graph), 'clipboard')
    expect(html).toContain('(figmeta)')
    const read = expectDefined(await parseFigmaClipboard(html), 'readable clipboard')
    const named = (name: string) =>
      expectDefined(
        read.nodes.find((record) => record.name === name),
        `record of ${name}`
      )
    return { ...read, named }
  }

  /** The layers pasted in a new document. */
  async paste(...layers: SceneNode[]) {
    const { nodes } = await this.copy(...layers)
    const graph = new SceneGraph()
    const ids = importClipboardNodes(nodes, graph, graph.getPages()[0].id)
    return { graph, pasted: ids.map((id) => expectDefined(graph.getNode(id))) }
  }
}

describe('layers copied for Figma', () => {
  test('are pasted with their look, layout and layers', async () => {
    const desk = new Desk()
    const look = {
      name: 'Analytics Overview',
      width: 300,
      height: 200,
      layoutMode: 'VERTICAL' as const,
      itemSpacing: 8,
      paddingTop: 20,
      paddingLeft: 24,
      cornerRadius: 12
    }
    const card = desk.add('FRAME', look)
    const lines = ['Analytics Overview', 'Track your key metrics in real time.']
    for (const line of lines) desk.text(line, {}, card.id)

    const { graph, pasted } = await desk.paste(card)
    expect(pasted).toHaveLength(1)
    expect(pasted[0]).toMatchObject(look)
    expect(graph.getChildren(pasted[0].id).map((layer) => layer.text)).toEqual(lines)
  })

  test('hug as they did', async () => {
    const desk = new Desk()
    const row = desk.add('FRAME', {
      name: 'Row',
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'FIXED'
    })
    desk.add('RECTANGLE', { width: 50, height: 50 }, row.id)
    expect((await desk.copy(row)).named('Row')).toMatchObject({
      stackMode: 'HORIZONTAL',
      stackPrimarySizing: 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE'
    })
  })

  test('keep the text of an instance, without counting it as an edit', async () => {
    const desk = new Desk()
    const button = desk.add('COMPONENT', { name: 'Button' })
    desk.text('Effective label', {}, button.id)
    const instance = expectDefined(desk.graph.createInstance(button.id, desk.page), 'instance')
    const { graph } = await desk.paste(button, instance)
    const [pasted] = graph.nodesOfType('INSTANCE')
    const [label] = graph.getChildren(pasted.id)
    expect(label.text).toBe('Effective label')
    expect(label.source.editedFields).toEqual([])
  })

  test('share the bytes of an image, under the SHA-1 that Figma checks', async () => {
    const desk = new Desk()
    const bytes = await Bun.file(`${FIXTURES}/vectorize/python_logo.png`).bytes()
    const { hash } = new FigmaAPI(desk.graph).createImage(bytes)
    const fill: Fill = {
      type: 'IMAGE',
      color: { r: 0, g: 0, b: 0, a: 1 },
      opacity: 1,
      visible: true,
      imageHash: hash,
      imageScaleMode: 'FILL'
    }
    const layers = ['one', 'two'].map((name) => desk.add('RECTANGLE', { name, fills: [fill] }))

    const { nodes, blobs } = await desk.copy(...layers)
    const images = nodes.flatMap(({ fillPaints = [] }) => fillPaints.map(({ image }) => image))
    const sha1 = new Uint8Array(await crypto.subtle.digest('SHA-1', bytes))
    expect(images).toHaveLength(2)
    expect(images.map((image) => image?.hash)).toEqual([sha1, sha1])
    const [blob, other] = images.map((image) => image?.dataBlob ?? -1)
    expect(other).toBe(blob)
    expect(blobs[blob]).toEqual(bytes)
    // Copying leaves the document alone.
    expect(layers[0].fills[0].imageHash).toBe(hash)
    expect(desk.graph.images.get(hash)).toBe(bytes)
  })
})

describe('text copied for Figma', () => {
  test('keeps how it resizes, so that Figma reflows it in its own font', async () => {
    const desk = new Desk()
    const modes = ['WIDTH_AND_HEIGHT', 'HEIGHT', 'NONE'] as const
    const layers = modes.map((textAutoResize) => desk.text(textAutoResize, { textAutoResize }))
    const { named } = await desk.copy(...layers)
    expect(modes.map((mode) => named(mode).textAutoResize)).toEqual([...modes])
  })

  test('is a record that Figma can edit, with no outline in a font that is not loaded', async () => {
    const desk = new Desk()
    const styled = desk.text('Hello World', {
      styleRuns: [
        { start: 0, length: 5, style: { fontWeight: 700 } },
        { start: 6, length: 5, style: { fontWeight: 400, italic: true } }
      ]
    })
    const record = (await desk.copy(styled)).named('Hello World')
    expect(record).toMatchObject({
      type: 'TEXT',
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
    const layout = expectDefined(record.derivedTextData, 'text layout')
    expect(layout.glyphs?.length).toBeGreaterThan(0)
    for (const glyph of layout.glyphs ?? []) expect(glyph).toEqual(NO_OUTLINE)
    expect(layout.baselines).toHaveLength(1)
    expect(layout.logicalIndexToCharacterOffsetMap).toHaveLength(styled.text.length)
    expect(layout.derivedLines).toEqual([{ directionality: 'LTR' }])
  })

  test('has an estimated layout when its font is unavailable', async () => {
    const desk = new Desk()
    const title = 'Analytics Overview'
    const missing = { fontFamily: 'Missing Preview Font', fontWeight: 700, fontSize: 56 }
    const box = { width: 552, height: 70, lineHeight: 67, textAutoResize: 'HEIGHT' as const }
    const record = (await desk.copy(desk.text(title, { ...missing, ...box }))).named(title)
    expect(record.textAutoResize).toBe('HEIGHT')
    const { glyphs = [], baselines = [], layoutSize } = record.derivedTextData ?? {}
    expect(glyphs).toHaveLength(title.length)
    for (const glyph of glyphs) expect(glyph).toEqual(NO_OUTLINE)
    expect(baselines).toHaveLength(1)
    expect(baselines[0].lineHeight).toBe(67)
    expect(baselines[0].width).toBeLessThanOrEqual(552)
    expect(layoutSize).toEqual({ x: 552, y: 70 })
  })

  test('in a slot is written with the slot, and each record with its own characters', async () => {
    const desk = new Desk()
    const body = 'card:body'
    const card = desk.add('COMPONENT', {
      componentPropertyDefinitions: [{ id: body, name: 'Body', type: 'SLOT', defaultValue: '' }]
    })
    desk.add(
      'FRAME',
      { name: 'Body', componentPropertyReferences: [{ propertyId: body, field: 'SLOT_CONTENT' }] },
      card.id
    )
    const instance = expectDefined(desk.graph.createInstance(card.id, desk.page), 'instance')
    const [slot] = desk.graph.getChildren(instance.id)
    const texts = [desk.text('In the slot', {}, slot.id), desk.text('Hi')]
    desk.graph.updateNode(instance.id, { componentPropertyAssignments: { [body]: '' } })

    const { nodes, named } = await desk.copy(instance, texts[1])
    const content = nodes.filter((record) => record.isSlotContent === true)
    expect(content.map((record) => record.name)).toEqual(['Body'])
    for (const { text } of texts) {
      const { textData, derivedTextData } = named(text)
      expect(textData?.characters).toBe(text)
      expect(derivedTextData?.logicalIndexToCharacterOffsetMap).toHaveLength(text.length)
    }
  })
})
