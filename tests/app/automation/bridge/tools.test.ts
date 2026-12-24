import { describe, expect, mock, spyOn, test } from 'bun:test'

import { noop } from 'es-toolkit'

import { clearReplyHTML, createReplyHTMLReader } from '@/app/ai/acp/reply-html'
import { agentAccess } from '@/app/ai/chat/preferences'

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

test('the app’s own chat keeps to looking, while an outside client keeps its tools', async () => {
  const doc = new OpenDocument()
  const args = { type: 'RECTANGLE', x: 0, y: 0, width: 10, height: 10 }
  const draw = (kind: string) =>
    doc.ask('tool', { name: 'create_shape', args, agent: { session: `session-${kind}`, kind } })
  agentAccess.value = 'read'
  try {
    await expect(draw('acp')).rejects.toThrow('change nothing')
    expect(await draw('mcp')).toMatchObject({ ok: true })
  } finally {
    agentAccess.value = 'ask'
  }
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

describe('write_html, naming HTML of the reply', () => {
  test('writes it as layers and ends its drawing', async () => {
    const doc = new OpenDocument()
    spyOn(doc.store, 'loadCanvasKit').mockResolvedValue(undefined as never)
    // The stand-in lays nothing out: without a page, HTML is read the way the CLI reads it.
    Reflect.deleteProperty(globalThis, 'document')
    const finish = mock((_callId: string) => undefined)
    const reader = createReplyHTMLReader({ start: noop, delta: noop, finish })
    reader.read('```kalka-html name=hero\n<section><h1>Signal</h1></section>\n```\n')

    await doc.tool('write_html', { html: '@reply:hero' })
    expect([...doc.graph.nodesOfType('TEXT')].map(({ text }) => text)).toEqual(['Signal'])
    expect(finish).toHaveBeenCalledTimes(1)
    clearReplyHTML()
  })

  test('says which name the reply does not have', async () => {
    const doc = new OpenDocument()
    const { error } = await doc.tool<{ error: string }>('write_html', { html: '@reply:hero' })
    expect(error).toContain('"hero"')
  })
})

describe('what a tool shows', () => {
  /** A document with a card on the canvas, and what is in the middle of it. */
  function shown() {
    const doc = new OpenDocument()
    const card = doc.draw('FRAME', { x: 1000, y: 2000, width: 2400, height: 400 })
    const { state, getViewportSize } = doc.store
    const { width, height } = getViewportSize()
    const view = () => ({
      zoom: state.zoom,
      x: (width / 2 - state.panX) / state.zoom,
      y: (height / 2 - state.panY) / state.zoom
    })
    return { doc, card, state, view }
  }

  test('is the point and the zoom it asks for', async () => {
    const { doc, view } = shown()
    await doc.tool('viewport_set', { x: 300, y: 200, zoom: 2 })
    expect(view()).toEqual({ zoom: 2, x: 300, y: 200 })
    expect(await doc.tool('viewport_get')).toMatchObject({ zoom: 2, center: { x: 300, y: 200 } })
  })

  test('is the whole of the layers it brings into view', async () => {
    const { doc, card, view } = shown()
    await doc.tool('viewport_zoom_to_fit', { ids: [card] })
    expect(view()).toMatchObject({ zoom: 0.75, x: 2200, y: 2200 })
  })

  test('is the layers it selects', async () => {
    const { doc, card, state } = shown()
    await doc.tool('select_nodes', { ids: [card] })
    expect([...state.selectedIds]).toEqual([card])
  })

  test('stays as it is for a page that is not on screen', async () => {
    const { doc, card, state, view } = shown()
    doc.store.select([card])
    const before = view()
    const other = doc.graph.addPage('Other').id
    const away = doc.draw('FRAME', { inside: other })
    await doc.tool('viewport_set', { x: 300, y: 200, zoom: 2 }, other)
    await doc.tool('select_nodes', { ids: [away] }, other)
    expect(view()).toEqual(before)
    expect([...state.selectedIds]).toEqual([card])
  })
})
