import { describe, expect, spyOn, test } from 'bun:test'

import { OpenDocument, openHalfLoaded, standInBrowser } from '#tests/helpers/automation'

standInBrowser()

describe('a tool on a page that is not on screen', () => {
  const FRAME = { name: 'Second frame', width: 70, height: 35 }

  test('reads its layers, which were not loaded yet, without CanvasKit', async () => {
    const { doc, second } = await openHalfLoaded(FRAME)
    const shown = doc.page
    const canvasKit = spyOn(doc.store, 'loadCanvasKit')
    expect(await doc.tool('find_nodes', { name: FRAME.name }, second)).toMatchObject({ count: 1 })
    expect(canvasKit).not.toHaveBeenCalled()
    expect(doc.page).toBe(shown)
  })

  test('adds to its layers', async () => {
    const { doc, second } = await openHalfLoaded(FRAME)
    const box = { type: 'RECTANGLE', x: 0, y: 0, width: 10, height: 10, name: 'Added' }
    await doc.tool('create_shape', box, second)
    expect(doc.names(second)).toEqual([FRAME.name, 'Added'])
  })

  test('measures them once they are laid out', async () => {
    const doc = new OpenDocument()
    const other = doc.graph.addPage('Other').id
    // The row hugs a child of 80 px, but still says 10.
    const row = doc.draw('FRAME', {
      inside: other,
      width: 10,
      height: 20,
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'FIXED'
    })
    doc.draw('FRAME', { inside: row, width: 80, height: 20 })
    expect(await doc.tool('get_node', { id: row }, other)).toMatchObject({ width: 80 })
  })
})

// The stdio server sends JSX as it is written, which once lost these.
describe('the render tool', () => {
  const FRAME = '<Frame name="Rendered" w={40} h={40} />'

  test('binds a fill to a variable by its name', async () => {
    const doc = new OpenDocument()
    const brand = doc.graph.createCollection('Brand').id
    const red = { r: 1, g: 0, b: 0, a: 1 }
    const primary = doc.graph.createVariable('Brand/primary', 'COLOR', brand, red)
    const jsx = "<Frame w={100} h={100} fill={designVar('Brand/primary')} />"
    const { id } = await doc.tool<{ id: string }>('render', { jsx })
    expect(doc.layer(id).boundVariables['fills/0/color']).toBe(primary.id)
  })

  test('takes the place of a layer', async () => {
    const doc = new OpenDocument()
    const placeholder = doc.draw('RECTANGLE', { x: 60, y: 30, width: 40, height: 40 })
    const { id } = await doc.tool<{ id: string }>('render', { jsx: FRAME, replace_id: placeholder })
    expect(doc.names()).toEqual(['Rendered'])
    expect(doc.layer(id)).toMatchObject({ x: 60, y: 30 })
  })

  test('goes between the layers of a frame', async () => {
    const doc = new OpenDocument()
    const frame = doc.draw('FRAME', { width: 200, height: 200 })
    for (const name of ['First', 'Second']) doc.draw('RECTANGLE', { name, inside: frame })
    await doc.tool('render', { jsx: FRAME, parent_id: frame, insert_index: 1 })
    expect(doc.names(frame)).toEqual(['First', 'Rendered', 'Second'])
  })
})
