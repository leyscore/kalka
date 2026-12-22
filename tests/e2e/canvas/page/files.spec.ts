import { readFileSync } from 'node:fs'

import type { Page } from '@playwright/test'

import { expect, test } from '#tests/e2e/fixtures'
import { CanvasHelper } from '#tests/helpers/canvas'

const SITE = 'https://files.example'
/** A clip that is red, then blue, 160 by 90. */
const CLIP = readFileSync('tests/fixtures/clip.webm')
const FONT = readFileSync(
  'node_modules/@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2'
)
const PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"><rect width="30" height="20" fill="lime"/></svg>'

const FILES: Record<string, { body: string | Buffer; contentType: string }> = {
  '/site.css': {
    contentType: 'text/css',
    body: '@font-face { font-family: Theirs; src: url(own.woff2) } h1 { font: 40px Theirs, serif; color: rgb(1, 2, 3) } .tile { width: 90px; height: 60px; background: url(tile.svg) }'
  },
  '/own.woff2': { contentType: 'font/woff2', body: FONT },
  '/tile.svg': { contentType: 'image/svg+xml', body: PICTURE },
  '/clip.webm': { contentType: 'video/webm', body: CLIP }
}

const PAGE = `<link rel="stylesheet" href="${SITE}/site.css">
<main><h1>iiiiiiii</h1><div class="tile"></div>
<video src="${SITE}/clip.webm" muted autoplay></video><script src="${SITE}/a.js"></script></main>`

/** Answers for the other site, and notes what it is asked. */
async function serve(page: Page): Promise<string[]> {
  const asked: string[] = []
  await page.route('https://api.iconify.design/**', (route) => route.fulfill({ json: {} }))
  await page.route(`${SITE}/**`, (route) => {
    const { pathname } = new URL(route.request().url())
    asked.push(pathname)
    const file = FILES[pathname]
    const headers = { 'Access-Control-Allow-Origin': '*' }
    return file ? route.fulfill({ ...file, headers }) : route.fulfill({ status: 404, headers })
  })
  return asked
}

async function open(page: Page) {
  await page.goto('/?test')
  const canvas = new CanvasHelper(page)
  await canvas.waitForInit()
  return canvas
}

function write(page: Page, html: string) {
  return page.evaluate(
    (html) => window.kalka?.test?.automation?.('tool', { name: 'write_html', args: { html } }),
    html
  )
}

/** How the canvas draws the page, in the frame of its artboard or of a preview. */
function drawn(page: Page, where: 'dom-scene' | 'state-preview' = 'dom-scene') {
  return page.evaluate((where) => {
    const frame = document.querySelector<HTMLIFrameElement>(`[data-test-id="${where}"] iframe`)
    const doc = frame?.contentDocument
    const view = frame?.contentWindow
    const heading = doc?.querySelector('h1')
    const tile = doc?.querySelector('.tile')
    const clip = doc?.querySelector('video')
    if (!doc || !view || !heading || !tile || !clip) return null
    const range = doc.createRange()
    range.selectNodeContents(heading)
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    context?.drawImage(clip, 0, 0)
    return {
      color: view.getComputedStyle(heading).color,
      // Each letter of the site's font is as wide: 8 of them at 40px.
      textWidth: Math.round(range.getBoundingClientRect().width),
      hasPicture: view.getComputedStyle(tile).backgroundImage.startsWith('url("data:image/svg'),
      clip: [clip.videoWidth, clip.videoHeight],
      pixel: [...(context?.getImageData(5, 5, 1, 1).data ?? [])],
      scripts: doc.querySelectorAll('script').length
    }
  }, where)
}

const COMPLETE = {
  color: 'rgb(1, 2, 3)',
  textWidth: 192,
  hasPicture: true,
  clip: [160, 90],
  scripts: 0
}

const isRed = ([red, , blue]: number[]) => red > 200 && blue < 60
const isBlue = ([red, , blue]: number[]) => blue > 200 && red < 60

test('a page brings its style sheet, font, picture and clip into the document', async ({
  page
}) => {
  const asked = await serve(page)
  const canvas = await open(page)
  await write(page, PAGE)
  await expect.poll(() => drawn(page)).toMatchObject(COMPLETE)
  expect(asked.toSorted()).toEqual(['/clip.webm', '/own.woff2', '/site.css', '/tile.svg'])
  await expect.poll(async () => isRed((await drawn(page))?.pixel ?? [])).toBe(true)

  // An edit reads the page again, from what the document has.
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const heading = [...(store?.graph.getAllNodes() ?? [])].find(({ text }) => text === 'iiiiiiii')
    if (heading) store?.updateNodeWithUndo(heading.id, { text: 'iiii' }, 'Type')
  })
  await expect.poll(async () => (await drawn(page))?.textWidth).toBe(96)
  expect(asked).toHaveLength(4)
  canvas.assertNoErrors()
})

test('a clip plays with its page, and is in its picture from afar', async ({ page }) => {
  await serve(page)
  const canvas = await open(page)
  await write(page, PAGE)
  await expect.poll(() => drawn(page)).toMatchObject(COMPLETE)
  await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    const artboard = [...(store?.graph.getAllNodes() ?? [])].find(({ written }) => written !== null)
    if (artboard) store?.select([artboard.id])
  })
  await page.getByTestId('states-play').click()
  await expect
    .poll(async () => isBlue((await drawn(page, 'state-preview'))?.pixel ?? []), {
      intervals: [50]
    })
    .toBe(true)
  // It rests once the clip has played.
  await expect(page.getByTestId('state-preview')).toHaveCount(0)
  expect(isRed((await drawn(page))?.pixel ?? [])).toBe(true)
  canvas.assertNoErrors()
})

test('a page that came without its files asks before it loads them', async ({ page }) => {
  const asked = await serve(page)
  const canvas = await open(page)
  await write(page, '<main><p>Bread</p></main>')
  // As in a document someone else wrote.
  await page.evaluate((html) => {
    const store = window.kalka?.getStore?.()
    const artboard = [...(store?.graph.getAllNodes() ?? [])].find(({ written }) => written !== null)
    if (!store || !artboard) return
    store.graph.updateNode(artboard.id, { written: { html }, writtenElement: null })
    store.select([artboard.id])
  }, PAGE)
  const section = page.getByTestId('page-files-section')
  await expect(section).toContainText('files.example')
  expect(asked).toEqual([])
  await section.getByRole('button', { name: 'Load into the document' }).click()
  await expect(section).toHaveCount(0)
  await expect.poll(() => drawn(page)).toMatchObject(COMPLETE)
  expect(asked).toHaveLength(4)
  canvas.assertNoErrors()
})
