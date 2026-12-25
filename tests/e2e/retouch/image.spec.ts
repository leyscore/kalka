import { expect, test, type Page } from '@playwright/test'
import { fromUint8Array } from 'js-base64'
import * as v from 'valibot'

import { drawPatchwork, storeImage } from '#tests/helpers/editor/picture'
import { useEditor } from '#tests/helpers/editor/session'

const editor = useEditor()
const WALL = '#2060c0'
const FRAME = '#c02020'
const DRAWN = '#20c060'
/** The photo: a frame hung on a wall. */
const PHOTO = [800, 600] as const
let answer: Uint8Array = new Uint8Array()
let asked: { url: string; body: Record<string, unknown> }[] = []
const Body = v.record(v.string(), v.unknown())

/** Stands in for fal, which answers with a plain image. */
test.beforeAll(async () => {
  const { page } = editor
  await page.route('https://fal.run/**', (route) => {
    asked.push({ url: route.request().url(), body: v.parse(Body, route.request().postDataJSON()) })
    return route.fulfill({ json: { image: { url: 'https://v3b.fal.media/files/new.png' } } })
  })
  await page.route('https://v3b.fal.media/**', (route) =>
    route.fulfill({
      body: Buffer.from(answer),
      contentType: 'image/png',
      headers: { 'access-control-allow-origin': '*' }
    })
  )
})

/** Puts the photo on the page, selected, in view. */
async function placePhoto(): Promise<string> {
  const photo = await drawPatchwork(
    editor,
    [...PHOTO],
    [
      [WALL, 0, 0, ...PHOTO],
      [FRAME, 350, 100, 100, 100]
    ]
  )
  const imageHash = await storeImage(editor, photo)
  return editor.page.evaluate((hash) => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('No document is open')
    const { graph, state } = store
    const old = graph.getNode(state.currentPageId)?.childIds.slice() ?? []
    for (const id of old) graph.deleteNode(id)
    const { id } = graph.createNode('RECTANGLE', state.currentPageId, {
      name: 'Photo',
      x: 0,
      y: 0,
      width: 400,
      height: 300,
      fills: [store.coveringImage(graph.images.get(hash) ?? new Uint8Array())]
    })
    store.select([id])
    store.zoomToFit()
    return id
  }, imageHash)
}

/** The size of a layer's image and the color of some of its pixels. */
function look(page: Page, id: string, points: [number, number][]) {
  return page.evaluate(
    async ({ id, points }) => {
      const graph = window.kalka?.getStore?.()?.graph
      const bytes = graph?.images.get(graph.getNode(id)?.fills[0]?.imageHash ?? '')
      if (!bytes) throw new Error('The layer has no image')
      const picture = await createImageBitmap(new Blob([bytes.slice()]))
      const ink = new OffscreenCanvas(picture.width, picture.height).getContext('2d')
      if (!ink) throw new Error('No 2D canvas')
      ink.drawImage(picture, 0, 0)
      const colors = points.map(([x, y]) => [...ink.getImageData(x, y, 1, 1).data])
      return { width: picture.width, height: picture.height, colors }
    },
    { id, points }
  )
}
const near = (r: number, g: number, b: number, a = 255) =>
  [r, g, b, a].map((value) => expect.closeTo(value, -1))
const hashOf = (id: string) =>
  editor.page.evaluate(
    (id) => window.kalka?.getStore?.()?.graph.getNode(id)?.fills[0]?.imageHash,
    id
  )

test.beforeEach(() => {
  asked = []
})

test('without a key, it is asked for over the design, then the retouch goes on', async () => {
  const { page } = editor
  const id = await placePhoto()
  const before = await hashOf(id)
  answer = await drawPatchwork(editor, [800, 600], [[WALL, 200, 100, 400, 400]])
  const remove = page.getByTestId('image-bar').getByRole('button', { name: 'Remove background' })
  const key = page.getByTestId('settings-key-dialog')

  // Nothing is asked of the service when none is given.
  await remove.click()
  await expect(key).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(key).toHaveCount(0)
  expect(asked).toEqual([])
  expect(await hashOf(id)).toBe(before)

  await remove.click()
  await page.getByTestId('provider-settings-api-key').fill('test-fal-key')
  await key.getByRole('button', { name: 'Save', exact: true }).click()
  await expect(key).toHaveCount(0)
  await expect.poll(() => hashOf(id)).not.toBe(before)
  expect(asked).toHaveLength(1)
})

test('only what is painted changes, in the same layer', async () => {
  const { page } = editor
  const id = await placePhoto()
  const before = await hashOf(id)
  answer = await drawPatchwork(editor, [1024, 1024], [[DRAWN, 0, 0, 1024, 1024]])

  await page.getByTestId('image-bar').getByRole('button', { name: 'Erase or change' }).click()
  const dialog = page.getByRole('dialog', { name: 'Erase or change' })
  await expect(dialog.getByTestId('retouch-submit')).toBeDisabled()
  const board = dialog.getByTestId('retouch-board')
  await expect(board).toBeVisible()
  const box = await board.boundingBox()
  if (!box) throw new Error('There is nothing to paint on')
  const at = (x: number, y: number) =>
    [box.x + (x / PHOTO[0]) * box.width, box.y + (y / PHOTO[1]) * box.height] as const
  for (const y of [110, 150, 190]) {
    await page.mouse.move(...at(355, y))
    await page.mouse.down()
    await page.mouse.move(...at(445, y), { steps: 4 })
    await page.mouse.up()
  }
  await expect(dialog.getByTestId('retouch-submit')).toHaveText('Erase')
  await dialog.getByTestId('retouch-wanted').fill('A round mirror')
  await expect(dialog.getByTestId('retouch-submit')).toHaveText('Change')
  await dialog.getByTestId('retouch-submit').click()
  await expect(dialog).toHaveCount(0)
  await expect.poll(() => hashOf(id)).not.toBe(before)

  expect(asked).toHaveLength(1)
  const [{ url, body }] = asked
  expect(url).toBe('https://fal.run/google/nano-banana-3/edit')
  expect(body).toMatchObject({
    prompt: expect.stringContaining('A round mirror'),
    image_urls: [expect.stringMatching(/^data:image\/jpeg;base64,/)],
    mask_url: expect.stringMatching(/^data:image\/png;base64,/),
    aspect_ratio: '1:1'
  })
  const after = await look(page, id, [
    [400, 150],
    [20, 20],
    [780, 580],
    [400, 400]
  ])
  expect([after.width, after.height]).toEqual([...PHOTO])
  const wall = near(0x20, 0x60, 0xc0)
  expect(after.colors).toEqual([near(0x20, 0xc0, 0x60), wall, wall, wall])
  await editor.canvas.undo()
  expect(await hashOf(id)).toBe(before)
})

test('an enlarged image has more pixels, and its layer the same size', async () => {
  const { page } = editor
  const id = await placePhoto()
  answer = await drawPatchwork(editor, [1600, 1200], [[WALL, 0, 0, 1600, 1200]])
  await page.getByTestId('image-bar').getByRole('button', { name: 'Enlarge' }).click()
  await page.getByRole('menuitem', { name: /Twice as large/ }).click()
  await expect.poll(async () => (await look(page, id, [])).width).toBe(1600)
  expect(asked[0]?.body).toMatchObject({ upscale_mode: 'factor', upscale_factor: 2 })
  expect(await editor.selected()).toMatchObject({ width: 400, height: 300 })
})

test('the background goes, and stays away in an enlarged image', async () => {
  const { page } = editor
  const id = await placePhoto()
  answer = await drawPatchwork(editor, [800, 600], [[FRAME, 350, 100, 100, 100]])
  await page.getByTestId('image-bar').getByRole('button', { name: 'Remove background' }).click()
  const corner = async () => (await look(page, id, [[5, 5]])).colors[0]?.[3]
  await expect.poll(corner).toBe(0)
  expect(asked.map(({ url }) => url)).toEqual(['https://fal.run/bria/rmbg-3'])

  // What was cut out stays cut out in an enlarged image, which services send back on white.
  answer = await drawPatchwork(
    editor,
    [1600, 1200],
    [
      ['#ffffff', 0, 0, 1600, 1200],
      [FRAME, 700, 200, 200, 200]
    ]
  )
  await page.getByTestId('image-bar').getByRole('button', { name: 'Enlarge' }).click()
  await page.getByRole('menuitem', { name: /Twice as large/ }).click()
  await expect.poll(async () => (await look(page, id, [])).width).toBe(1600)
  const { colors } = await look(page, id, [
    [5, 5],
    [800, 300]
  ])
  expect(colors).toEqual([[0, 0, 0, 0], near(0xc0, 0x20, 0x20)])
})

test('a new image starts from the selected one, and leaves it as it is', async () => {
  const { page } = editor
  const id = await placePhoto()
  const before = await hashOf(id)
  answer = await drawPatchwork(editor, [64, 64], [[DRAWN, 0, 0, 64, 64]])
  await page.getByTestId('image-bar').getByRole('button', { name: 'Start from this image' }).click()
  const dialog = page.getByRole('dialog', { name: 'Generate image' })
  await expect(dialog.getByTestId('generate-examples').getByRole('img')).toHaveCount(1)
  await expect(dialog.getByTestId('generate-shape')).toContainText('4:3')
  await dialog.getByTestId('generate-model').click()
  await expect(page.getByRole('option', { name: /Recraft/ })).toHaveCount(0)
  await page.getByRole('option', { name: 'Seedream 5.5' }).click()

  const chooser = page.waitForEvent('filechooser')
  await dialog.getByTestId('generate-add-example').click()
  await (
    await chooser
  ).setFiles({
    name: 'lamp.png',
    mimeType: 'image/png',
    buffer: Buffer.from(answer)
  })
  await expect(dialog.getByTestId('generate-examples').getByRole('img')).toHaveCount(2)
  await dialog.getByTestId('generate-prompt').fill('The same room in the morning')
  await dialog.getByTestId('generate-submit').click()
  await expect.poll(async () => (await editor.layers()).length).toBe(2)
  expect(asked[0]?.url).toBe('https://fal.run/bytedance/seedream/v5.5/edit')
  expect(asked[0]?.body.image_urls).toHaveLength(2)
  expect(await hashOf(id)).toBe(before)
})

test('a photo of a page written in HTML is retouched where it is, from its menu too', async () => {
  const { page } = editor
  const photo = await drawPatchwork(editor, [...PHOTO], [[WALL, 0, 0, ...PHOTO]])
  answer = await drawPatchwork(editor, [...PHOTO], [[DRAWN, 0, 0, ...PHOTO]])
  const id = await page.evaluate(
    async (source) => {
      const html = `<main style="width: 600px"><img class="photo" alt="Room" width="400" height="300" src="${source}"></main>`
      await window.kalka?.test?.automation?.('tool', { name: 'write_html', args: { html } })
      const store = window.kalka?.getStore?.()
      const written = [...(store?.graph.getAllNodes() ?? [])].filter(
        ({ writtenElement, fills }) => writtenElement && fills.some(({ type }) => type === 'IMAGE')
      )
      store?.select(written.slice(-1).map((layer) => layer.id))
      store?.zoomToFit()
      return written.at(-1)?.id ?? ''
    },
    `data:image/png;base64,${fromUint8Array(photo)}`
  )
  const shown = page.frameLocator('iframe[data-kalka-artboard]').first().locator('.photo')
  const before = await shown.getAttribute('src')

  await page.getByRole('treeitem', { name: 'photo', exact: true }).click({ button: 'right' })
  await page.getByTestId('context-edit-image').hover()
  await page.getByTestId('context-remove-background').click()
  await expect
    .poll(async () => (await look(page, id, [[5, 5]])).colors[0]?.[1])
    .toBeGreaterThan(180)
  await expect(shown).not.toHaveAttribute('src', before ?? '')

  answer = await drawPatchwork(editor, [1600, 1200], [[WALL, 0, 0, 1600, 1200]])
  await page.getByRole('treeitem', { name: 'photo', exact: true }).click({ button: 'right' })
  await page.getByTestId('context-edit-image').hover()
  await page.getByTestId('context-enlarge-2').click()
  await expect.poll(async () => (await look(page, id, [])).width).toBe(1600)
})
