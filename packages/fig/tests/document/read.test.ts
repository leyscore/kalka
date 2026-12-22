import { describe, expect, test } from 'bun:test'

import {
  documentOf,
  idOf,
  instanceOf,
  layer,
  openLayers,
  RED,
  solidPaint
} from '#fig-tests/helpers/records'
import { planComponentConstruction } from '#fig/document/components'
import { createDocumentReader } from '#fig/document/read'
import { indexRecords } from '#fig/instance-overrides/source-index'

describe('a page that shows a component of another page', () => {
  function drawPages() {
    const label = layer('TEXT', { name: 'Label', textData: { characters: 'Save' } })
    const button = layer('SYMBOL', { name: 'Button' }, [label])
    const placed = instanceOf(button)
    const design = layer('CANVAS', { name: 'Design' }, [placed])
    const parts = layer('CANVAS', { name: 'Parts' }, [button])
    const pages = [design, parts]
    // Records come in any order, and the position of each says where it goes.
    const records = documentOf(pages).toReversed()
    return { button, placed, design, parts, pages, records }
  }
  const labelOn = (reader: ReturnType<typeof createDocumentReader>, page: string) =>
    reader.readPage(page).children[0].children[0].properties

  test('is read alone, with what is in that component', () => {
    const { button, design, parts, records } = drawPages()
    const reader = createDocumentReader(records)
    expect(reader.pages.map(({ name }) => name).slice(1)).toEqual(['Design', 'Parts'])
    expect(reader.readPage(idOf(design)).children[0].mainComponentId).toBe(idOf(button))
    expect(labelOn(reader, idOf(design)).textData?.characters).toBe('Save')
    expect(reader.readPage(idOf(parts)).children[0].sourceId).toBe(idOf(button))
    expect(() => reader.readPage(idOf(button))).toThrow('Unknown page')
  })

  test('is the same when read again, whatever was done to what was read', () => {
    const { design, records } = drawPages()
    const reader = createDocumentReader(records)
    labelOn(reader, idOf(design)).opacity = 0.2
    const copy =
      reader.sourceRecords.find(({ guid }) => guid === label.record.guid) ??
      reader.sourceRecords.find(({ type }) => type === 'TEXT')
    if (!copy?.textData) throw new Error('The label is not among the records')
    copy.textData.characters = 'Changed'

    const again = labelOn(reader, idOf(design))
    expect(again.opacity).toBeUndefined()
    expect(again.textData?.characters).toBe('Save')
  })

  test('plans that component once, on its own page', () => {
    const { button, design, parts, records } = drawPages()
    const reader = createDocumentReader(records)
    const shown = reader.readPage(idOf(design))
    const defined = reader.readPage(idOf(parts))
    const [planned, ...others] = reader.planComponents([shown, defined])
    expect(others).toEqual([])
    expect(planned).toMatchObject({
      sourceId: idOf(button),
      parentSourceId: idOf(parts),
      pageSourceId: idOf(parts)
    })
    expect(reader.planComponents([shown]).map(({ sourceId }) => sourceId)).toEqual([idOf(button)])

    // It was read with its page already, so it is not read a second time.
    const readAgain = () => {
      throw new Error('The component was read twice')
    }
    const [reused] = planComponentConstruction([shown, defined], readAgain, indexRecords(records))
    expect(reused.occurrence).toBe(defined.children[0])
  })

  test('opens with one component, and an instance of it', () => {
    const { button, placed, parts, pages } = drawPages()
    const { graph, at } = openLayers(pages)
    expect(
      graph
        .getPages()
        .map(({ name }) => name)
        .slice(1)
    ).toEqual(['Design', 'Parts'])
    expect(at(button).parentId).toBe(at(parts).id)
    expect(at(placed).componentId).toBe(at(button).id)
    expect(at(placed, 'Label').text).toBe('Save')
    const components = [...graph.getAllNodes()].filter(({ type }) => type === 'COMPONENT')
    expect(components).toEqual([at(button)])
  })
})

// One box that is not a number breaks the bounds of its page. Figma saves a few such values itself,
// and they mean something there: no spacing of its own, no limit.
test('a number that is not finite is read as missing, unless Figma saves it so', () => {
  const card = layer('FRAME', {
    size: { x: 40, y: 30 },
    strokePaints: [solidPaint(RED)],
    strokeWeight: Number.NaN,
    borderTopWeight: Number.POSITIVE_INFINITY,
    stackMode: 'HORIZONTAL',
    stackSpacing: 12,
    stackCounterSpacing: Number.NaN,
    maxSize: { value: { x: 200, y: Number.POSITIVE_INFINITY } },
    opacity: 0.5
  })
  expect(openLayers([card]).at(card)).toMatchObject({
    width: 40,
    height: 30,
    strokeWeight: 1,
    strokes: [{ weight: 1 }],
    borderTopWeight: 0,
    counterAxisSpacing: 12,
    maxWidth: 200,
    maxHeight: null,
    opacity: 0.5
  })
})
