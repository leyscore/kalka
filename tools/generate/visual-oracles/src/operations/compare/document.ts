import path from 'node:path'

import { parseManifest, type Target } from '#visual/document/manifest'
import { exportFromFigma } from '#visual/figma'
import { areaOf, differentPixels, drawDifference, fitImage, imageSize } from '#visual/images'
import { writeJSON } from '#visual/options'
import { chromium, type Page } from '@playwright/test'
import { $ } from 'bun'
import { defineCommand } from 'citty'
import { kebabCase } from 'es-toolkit'

const VIEWPORT = { width: 1280, height: 800 }
const DOCUMENT_ROUTE = '/__visual-oracle-document.fig'
/** Nothing but the canvas, and the hook that tells when it is still. */
const APP_FLAGS = 'test&no-chrome&no-rulers&navigation-benchmark'

async function openDocument(page: Page, appURL: string, file: string): Promise<void> {
  const body = Buffer.from(await Bun.file(file).bytes())
  await page.route(`**${DOCUMENT_ROUTE}`, (route) =>
    route.fulfill({ contentType: 'application/octet-stream', body })
  )
  await page.goto(`${appURL}${appURL.includes('?') ? '&' : '?'}${APP_FLAGS}`)
  await page.locator('[data-test-id="canvas-element"][data-ready="1"]').waitFor({ timeout: 30_000 })
  await page.evaluate((url) => window.kalka?.openFile?.(url), DOCUMENT_ROUTE)
  const isOpen = () => window.kalka?.getStore?.().state.preparation == null
  await page.waitForFunction(isOpen, undefined, { timeout: 120_000 })
}

/** Centers a target on the canvas and pictures it once the canvas is still. */
async function pictureTarget(page: Page, target: Target, output: string) {
  const layer = await page.evaluate(
    async ({ target, viewport }) => {
      const store = window.kalka?.getStore?.()
      if (!store) throw new Error('Kalka store unavailable')
      const { graph, state } = store
      const parent = graph.getPages().find((candidate) => candidate.name === target.page)
      if (!parent) throw new Error(`Kalka page missing: ${target.page}`)
      await store.switchPage(parent.id)

      const roots = graph.getChildren(parent.id)
      const node = roots.find(({ id, name }) =>
        target.kalkaNodeId ? id === target.kalkaNodeId : name === target.node
      )
      if (!node) throw new Error(`Kalka layer missing: ${target.page} / ${target.node}`)
      const { width, height } = node
      const origin = graph.getAbsolutePosition(node.id)
      state.zoom = target.scale
      state.panX = viewport.width / 2 - (origin.x + width / 2) * target.scale
      state.panY = viewport.height / 2 - (origin.y + height / 2) * target.scale
      store.requestRepaint()
      const nextFrame = () => new Promise(requestAnimationFrame)
      await nextFrame()
      await nextFrame()
      await window.kalka?.test?.navigation?.waitForSettlement()
      return { pageId: parent.id, nodeId: node.id, pageRoots: roots.length, width, height }
    },
    { target, viewport: VIEWPORT }
  )
  const width = layer.width * target.scale
  const height = layer.height * target.scale
  const clip = {
    x: (VIEWPORT.width - width) / 2,
    y: (VIEWPORT.height - height) / 2,
    width,
    height
  }
  await page.screenshot({ path: output, clip })
  return { ...layer, clip }
}

function requireExpectedLayer(
  target: Target,
  layer: { pageRoots: number; width: number; height: number }
): void {
  if (layer.pageRoots < target.minimumPageRoots)
    throw new Error(
      `${target.page} has ${layer.pageRoots} roots; expected at least ${target.minimumPageRoots}`
    )
  const expected = { width: target.expectedWidth, height: target.expectedHeight }
  for (const side of ['width', 'height'] as const) {
    if (expected[side] !== undefined && layer[side] !== expected[side])
      throw new Error(`${target.node} ${side} ${layer[side]}; expected ${expected[side]}`)
  }
}

async function compareTarget(page: Page, target: Target, output: string, exportFigma: boolean) {
  const image = (name: string) =>
    path.join(output, `${kebabCase(target.page)}--${kebabCase(target.node)}`, `${name}.png`)
  await $`mkdir -p ${path.dirname(image('figma'))}`
  if (exportFigma) await exportFromFigma(target.figmaNodeId, image('figma'), target.scale)
  const metadata = await pictureTarget(page, target, image('kalka'))
  requireExpectedLayer(target, metadata)

  const figmaSize = await imageSize(image('figma'))
  const kalkaSize = await imageSize(image('kalka'))
  const compared = figmaSize === kalkaSize ? image('kalka') : image('kalka-normalized')
  if (figmaSize !== kalkaSize) await fitImage(image('kalka'), figmaSize, compared)

  const pixels = await differentPixels(image('figma'), compared, target.fuzz)
  const differentPercent = (pixels / areaOf(figmaSize)) * 100
  await drawDifference(image('figma'), compared, image('diff'))
  await $`magick ${image('diff')} -filter point -resize 400% ${image('heatmap')}`.quiet()

  const passed = differentPercent <= target.maximumDifferentPercent
  await writeJSON(path.join(path.dirname(image('figma')), 'metrics.json'), {
    target,
    figmaSize,
    kalkaSize,
    metadata,
    fuzz: target.fuzz,
    differentPixels: pixels,
    differentPercent,
    maximumDifferentPercent: target.maximumDifferentPercent,
    passed
  })
  console.log(`${passed ? 'PASS' : 'FAIL'} ${target.page} / ${target.node}`)
  console.log(`  ${differentPercent.toFixed(3)}% pixels differ (${target.fuzz} fuzz)`)
  return passed
}

export default defineCommand({
  meta: {
    name: 'document',
    description: 'Compare the layers a manifest lists, on the canvas of a running app'
  },
  args: {
    manifest: { type: 'positional', required: true, description: 'The JSON manifest' },
    output: { type: 'string', alias: 'o', description: "Overrides the manifest's output folder" },
    headed: { type: 'boolean', default: false, description: 'Show the browser' },
    'skip-figma-export': {
      type: 'boolean',
      default: false,
      description: 'Compare with the images an earlier run exported'
    }
  },
  async run({ args }) {
    const manifest = parseManifest(await Bun.file(args.manifest).text())
    const output = path.resolve(args.output ?? manifest.output ?? '/tmp/kalka-document-oracle')
    const browser = await chromium.launch({ headless: !args.headed })
    try {
      const page = await browser.newPage({ viewport: VIEWPORT, ignoreHTTPSErrors: true })
      await openDocument(page, manifest.appURL, path.resolve(manifest.document))
      for (const target of manifest.targets) {
        const passed = await compareTarget(page, target, output, !args['skip-figma-export'])
        if (!passed) process.exitCode = 1
      }
    } finally {
      await browser.close()
    }
    const name = path.basename(manifest.document)
    console.log(`Compared ${manifest.targets.length} targets from ${name}`)
  }
})
