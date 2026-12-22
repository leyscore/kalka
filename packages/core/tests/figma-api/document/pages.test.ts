import { describe, expect, test } from 'bun:test'

import { ids, type Kind, names, paint, Script } from '../helpers/script'

describe('pages', () => {
  test('a new document opens on its only page', () => {
    const { root, currentPage } = new Script()
    expect(root.children.map((page) => page.type)).toEqual(['CANVAS'])
    expect(currentPage).toMatchObject({ type: 'CANVAS', name: 'Page 1' })
  })

  test('a page can be added, renamed and opened', () => {
    const figma = new Script()
    const added = figma.createPage()
    added.name = 'Page 2'
    expect(added.type).toBe('CANVAS')
    expect(names(figma.root.children)).toEqual(['Page 1', 'Page 2'])
    figma.currentPage = added
    expect(figma.currentPage.name).toBe('Page 2')
  })

  test('the background of an imported page is read, and set as the page colour', () => {
    const figma = new Script()
    const page = figma.stored(figma.currentPage)
    const sky = { r: 0.5, g: 0.75, b: 1, a: 1 }
    const imported = { type: 'SOLID', color: sky, opacity: 1, visible: true, blendMode: 'NORMAL' }
    figma.graph.editNodeRaw(page.id, (draft) => {
      draft.source = structuredClone(draft.source)
      draft.source.fig.rawNodeFields.backgroundPaints = [imported]
    })
    expect(figma.currentPage.backgrounds as unknown[]).toEqual([imported])

    const red = { r: 1, g: 0, b: 0, a: 1 }
    figma.currentPage.backgrounds = [
      { type: 'SOLID', color: red, opacity: 0.5, visible: true, blendMode: 'NORMAL' }
    ]
    expect(figma.currentPage.backgrounds[0]?.color).toEqual(red)
    expect(page.source.fig.rawNodeFields.backgroundColor).toEqual(red)
  })
})

describe('new layers', () => {
  test.each<Kind>([
    'COMPONENT',
    'ELLIPSE',
    'FRAME',
    'LINE',
    'POLYGON',
    'RECTANGLE',
    'SECTION',
    'STAR',
    'TEXT',
    'VECTOR'
  ])('a %s goes on the current page', (kind) => {
    const figma = new Script()
    const layer = figma.draw(kind)
    expect(layer.type).toBe(kind)
    expect(layer.parent?.id).toBe(figma.currentPage.id)
    expect(ids(figma.currentPage.children)).toEqual([layer.id])
  })

  test('are found by their id, at once or later', async () => {
    const figma = new Script()
    const { id } = figma.draw('FRAME')
    expect(figma.getNodeById(id)?.id).toBe(id)
    expect((await figma.getNodeByIdAsync(id))?.id).toBe(id)
    expect(figma.getNodeById('nonexistent')).toBeNull()
    expect(await figma.getNodeByIdAsync('0:404')).toBeNull()
  })

  test('are not selected until a script selects them', () => {
    const figma = new Script()
    const frame = figma.draw('FRAME')
    expect(figma.currentPage.selection).toEqual([])
    figma.currentPage.selection = [frame]
    expect(ids(figma.currentPage.selection)).toEqual([frame.id])
  })
})

describe('a layer as text', () => {
  test('toJSON lists its fields and its layers', () => {
    const figma = new Script()
    const card = figma.draw('FRAME', { name: 'Card', size: [300, 200], fills: [paint(1, 1, 1)] })
    figma.draw('RECTANGLE', { inside: card })
    expect(card.toJSON()).toMatchObject({
      name: 'Card',
      width: 300,
      fills: [{ type: 'SOLID' }],
      children: [{ type: 'RECTANGLE' }]
    })
  })

  test('toString tells its type and its name', () => {
    const card = new Script().draw('FRAME', { name: 'Card' })
    expect(card.toString()).toMatch(/FRAME.*Card/)
  })
})

describe('createImage', () => {
  const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0])

  test('names an image after its bytes, which the document keeps', () => {
    const figma = new Script()
    const { hash } = figma.createImage(PNG)
    expect(figma.createImage(PNG).hash).toBe(hash)
    expect(figma.createImage(JPEG).hash).not.toBe(hash)
    expect(figma.graph.images.get(hash)).toEqual(PNG)
  })

  test.each([
    ['a PNG', PNG],
    ['no data', new Uint8Array()]
  ])('gives %s 40 hexadecimal digits', (_name, bytes) => {
    expect(new Script().createImage(bytes).hash).toMatch(/^[0-9a-f]{40}$/)
  })
})
