import { readFile } from 'node:fs/promises'

import { strFromU8, unzipSync } from 'fflate'
import { toUint8Array } from 'js-base64'

import type { ExportSetting, SceneNode } from '@kalka/scene-graph'
import { computeImageHash } from '@kalka/scene-graph/images'

import { expect, expectInViewport, test, useEditorSetup } from '#tests/e2e/fixtures'
import { editorStore } from '#tests/helpers/editor/store'
import { ExportPanel, selectOnly } from '#tests/helpers/export-panel'

test.use({ viewport: { width: 1440, height: 1100 } })

const editor = useEditorSetup()
let panel: ExportPanel

test.beforeEach(() => {
  panel = new ExportPanel(editor.canvas)
})
test.afterEach(() => editor.canvas.assertNoErrors())

const as = (format: ExportSetting['format'], scale = 1): ExportSetting => ({ scale, format })

/** Selects one square for each list of exports it is set to make. */
const selectSquares = (...exports: ExportSetting[][]) =>
  selectOnly(
    editor.canvas,
    exports.map((exportSettings, index) => ({ name: `Square ${index + 1}`, exportSettings }))
  )

test('new selection starts with empty export settings', async () => {
  await selectSquares([])
  await expect(panel.section).toBeVisible()
  await expect(panel.rows).toHaveCount(0)
  await expect(panel.button).toHaveCount(0)
  await expect(panel.previewToggle).toHaveCount(0)
})

test('export rows are added and removed', async () => {
  await selectSquares([])
  await panel.add()
  await expect(panel.rows).toHaveCount(1)
  await expect(panel.button).toContainText('Square 1')
  await panel.add()
  await expect(panel.rows).toHaveCount(2)
  await panel.remove()
  await expect(panel.rows).toHaveCount(1)
})

test('the format menu lists what a layer exports to, all within reach', async () => {
  await selectSquares([as('png')])
  await panel.format().click()
  for (const name of ['PNG', 'JPG', 'WEBP', 'SVG', 'PDF', 'PPTX'])
    await expect(panel.option(name)).toBeVisible()
  // A .fig file holds a document, not a layer.
  await expect(panel.option(/fig/i)).toHaveCount(0)

  await expectInViewport(editor.page, panel.option('JPG'))
  await panel.option('JPG').click()
  await expect(panel.format()).toHaveText('JPG')
})

test('formats without pixels have no scale', async () => {
  await selectSquares([as('png')])
  await expect(panel.scale()).toHaveCount(1)
  for (const name of ['SVG', 'PPTX']) {
    await panel.chooseFormat(name)
    await expect(panel.format()).toHaveCount(1)
    await expect(panel.scale()).toHaveCount(0)
  }
})

test('format selector works with multiple export rows', async () => {
  await selectSquares([as('png'), as('svg')])
  await panel.chooseFormat('JPG', 0)
  await panel.chooseFormat('PDF', 1)
  expect(await panel.settings()).toEqual([[as('jpg'), as('pdf')]])
})

test('multi-select add and edit applies to all selected layers', async () => {
  await selectSquares([], [])
  await panel.add()
  await expect(panel.button).toContainText('Export 2 layers')
  expect(await panel.settings()).toEqual([[as('png')], [as('png')]])

  await panel.scale().fill('2.5x')
  await panel.scale().press('Enter')
  await expect.poll(() => panel.settings()).toEqual([[as('png', 2.5)], [as('png', 2.5)]])
})

test('mixed export settings are indicated', async () => {
  await selectSquares([as('png')], [as('jpg', 2)])
  await expect(panel.section).toContainText('Mixed')
})

test('undo reverts export setting edits', async () => {
  await selectSquares([], [])
  await panel.add()
  expect(await panel.settings()).toEqual([[as('png')], [as('png')]])
  await editor.canvas.undo()
  expect(await panel.settings()).toEqual([[], []])
  await expect(panel.rows).toHaveCount(0)
})

test('preview toggle shows image with blob src', async () => {
  await selectSquares([as('png')])
  await panel.previewToggle.click()
  const preview = panel.section.locator('img')
  await expect(preview).toBeVisible({ timeout: 10_000 })
  await expect(preview).toHaveAttribute('src', /^blob:/)
})

test('one export downloads as its file, and several as one zip', async () => {
  const names: Array<[ExportSetting[], file: string]> = [
    [[as('png')], 'Square 1@1x.png'],
    [[as('pptx')], 'Square 1.pptx'],
    [[as('png'), as('svg')], 'Square 1.zip']
  ]
  for (const [exports, name] of names) {
    await selectSquares(exports)
    expect((await panel.download()).suggestedFilename()).toBe(name)
  }
})

test.describe('HTML export of a layer with an image', () => {
  /** The smallest PNG there is, 1 × 1. */
  const pixel = toUint8Array(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
  )
  const imageHash = computeImageHash(pixel)

  test.beforeEach(async () => {
    const store = await editorStore(editor.page)
    await store.evaluate(
      ({ graph }, [hash, bytes]) => graph.images.set(hash, new Uint8Array(bytes)),
      [imageHash, Array.from(pixel)] as const
    )
    const color = { r: 0, g: 0, b: 0, a: 1 }
    const fills: SceneNode['fills'] = [
      { type: 'IMAGE', imageHash, imageScaleMode: 'FILL', color, opacity: 1, visible: true }
    ]
    await selectOnly(editor.canvas, [{ name: 'Photo', fills, exportSettings: [as('html')] }])
  })

  test('downloads the page and its images as a zip', async () => {
    const download = await panel.download()
    expect(download.suggestedFilename()).toBe('Photo.zip')
    const files = unzipSync(new Uint8Array(await readFile(await download.path())))
    const image = `Photo.assets/images/${imageHash}.png`
    expect(files[image]).toEqual(pixel)
    const page = strFromU8(files['Photo.html'])
    expect(page).toContain(`src="${image}"`)
    expect(page).not.toContain('data:image/png;base64')
  })

  test('can be one file with its images embedded', async () => {
    await panel.section.getByRole('checkbox', { name: 'Single file, images embedded' }).click()
    const download = await panel.download()
    expect(download.suggestedFilename()).toBe('Photo.html')
    expect(await readFile(await download.path(), 'utf8')).toContain('src="data:image/png;base64,')
  })
})

test('frames exported to React download as the routes of one project', async () => {
  await selectSquares([as('png')], [as('png')])
  await panel.chooseFormat('React')
  const download = await panel.download()
  const archive = unzipSync(new Uint8Array(await readFile(await download.path())))
  const routes = Object.keys(archive).filter((path) => path.startsWith('src/routes/'))
  expect(routes).toEqual([
    'src/routes/index.tsx',
    'src/routes/square-2.tsx',
    'src/routes/__root.tsx'
  ])
})

test('frames exported to Astro download as the pages of one project', async () => {
  await selectSquares([as('png')], [as('png')])
  await panel.chooseFormat('Astro')
  await expect(panel.scale()).toHaveCount(0)
  const download = await panel.download()
  const archive = unzipSync(new Uint8Array(await readFile(await download.path())))
  const pages = Object.keys(archive).filter((path) => path.startsWith('src/pages/'))
  expect(pages).toEqual(['src/pages/index.astro', 'src/pages/square-2.astro'])
})

test('frames exported to WordPress download as one theme', async () => {
  await selectSquares([as('png')], [as('png')])
  await panel.chooseFormat('WordPress')
  await expect(panel.scale()).toHaveCount(0)
  const download = await panel.download()
  const archive = unzipSync(new Uint8Array(await readFile(await download.path())))
  const files = Object.keys(archive)
  const folders = new Set(files.map((path) => path.split('/')[0]))
  expect(folders.size).toBe(1)
  const [theme] = folders
  expect(files).toEqual(expect.arrayContaining([`${theme}/style.css`, `${theme}/theme.json`]))
})
