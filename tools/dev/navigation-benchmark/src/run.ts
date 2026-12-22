import path from 'node:path'

import { chromium, type Browser, type Page } from '@playwright/test'

import { traceBrowser } from './chromium-trace.ts'
import { navigationMetrics, type NavigationMetrics } from './metrics.ts'
import type { RunOptions } from './options.ts'
import { readJSON, RecordingSchema, type Recording } from './recording.ts'
import { replay } from './replay.ts'
import { drawShapes, openDocument } from './scenario.ts'

function gpuArgs(isSoftware: boolean): string[] {
  if (isSoftware) return ['--enable-unsafe-swiftshader']
  const metal = process.platform === 'darwin' ? ['--use-angle=metal'] : []
  return ['--ignore-gpu-blocklist', '--enable-gpu', ...metal]
}

/** The GPU that draws the page: timings of a software one say nothing about real ones. */
function readGPU(page: Page): Promise<{ renderer: string; vendor: string }> {
  return page.evaluate(() => {
    const gl = document.createElement('canvas').getContext('webgl2')
    if (!gl) return { renderer: 'unavailable', vendor: 'unavailable' }
    const real = gl.getExtension('WEBGL_debug_renderer_info')
    const read = (name: GLenum) => String(gl.getParameter(name) ?? 'unknown')
    return {
      renderer: read(real?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
      vendor: read(real?.UNMASKED_VENDOR_WEBGL ?? gl.VENDOR)
    }
  })
}

const settle = (page: Page) =>
  page.evaluate(() => window.kalka?.test?.navigation?.waitForSettlement())

async function openApp(browser: Browser, url: string): Promise<Page> {
  const page = await browser.newPage({
    deviceScaleFactor: 2,
    viewport: { width: 1280, height: 800 }
  })
  const flags = 'test&no-chrome&no-rulers&navigation-benchmark'
  await page.goto(`${url}${url.includes('?') ? '&' : '?'}${flags}`)
  return page
}

/** Shows what the options ask for, from where the gesture starts. */
async function prepare(page: Page, options: RunOptions, gesture: Recording): Promise<void> {
  await page.locator('[data-test-id="canvas-element"][data-ready="1"]').waitFor({ timeout: 30_000 })
  if (options.scenario === 'current-document') {
    if (options.document) await openDocument(page, options.document)
  } else {
    await drawShapes(page, options.scenario)
    await settle(page)
    await page.evaluate((viewport) => {
      const store = window.kalka?.getStore?.()
      if (!store) throw new Error('Kalka has no document open')
      Object.assign(store.state, viewport)
      store.requestRepaint()
    }, gesture.initialViewport)
  }
  await settle(page)
}

/** Changes a layer, and waits until the scene has the change if asked to. */
async function mutate(
  page: Page,
  change: { id: string; opacity: number },
  waitsForScene: boolean
): Promise<void> {
  const before = await page.evaluate(({ id, opacity }) => {
    const store = window.kalka?.getStore?.()
    if (!store?.graph.getNode(id)) throw new Error(`No layer ${id} to change in the document`)
    const { sceneVersion } = store.state
    store.graph.updateNode(id, { opacity })
    return sceneVersion
  }, change)
  if (!waitsForScene) return
  await page.waitForFunction(
    (version) => (window.kalka?.getStore?.().state.sceneVersion ?? version) > version,
    before
  )
}

/** Records the gesture of the options, or the change of a layer, and what the browser did. */
async function record(page: Page, options: RunOptions, gesture: Recording): Promise<Recording> {
  await page.evaluate((name) => window.kalka?.test?.navigation?.startRecording(name), gesture.name)
  const trace = options['no-trace']
    ? undefined
    : await traceBrowser(page, { cpuProfile: options['cpu-profile'] })

  const { 'mutate-node': id, 'mutate-opacity': opacity } = options
  const isMutation = id !== undefined && opacity !== undefined
  const replaysAfter = options['replay-after-mutation']
  if (isMutation) await mutate(page, { id, opacity }, replaysAfter)
  if (!isMutation || replaysAfter) await replay(page, gesture.wheel, options.mode)

  await settle(page)
  await trace?.stop(path.join(options.output, 'trace.json.gz'))
  const recording = await page.evaluate(() => window.kalka?.test?.navigation?.stopRecording())
  if (!recording) throw new Error('This build of Kalka does not record navigation')
  return recording
}

/** Runs a benchmark, and writes what it recorded and measured in the output folder. */
export async function runBenchmark(options: RunOptions): Promise<NavigationMetrics> {
  const gesture = await readJSON(RecordingSchema, options.gesture)
  const isSoftware = options['software-gpu']
  const browser = await chromium.launch({ headless: true, args: gpuArgs(isSoftware) })
  try {
    const page = await openApp(browser, options.url)
    const glInfo = await readGPU(page)
    if (!isSoftware && /swiftshader/i.test(glInfo.renderer))
      throw new Error(`Chromium draws with ${glInfo.renderer}; pass --software-gpu to allow it`)

    await prepare(page, options, gesture)
    const recording = await record(page, options, gesture)
    const metrics = navigationMetrics(recording)
    const environment = {
      url: options.url,
      mode: options.mode,
      scenario: options.scenario,
      traceEnabled: !options['no-trace'],
      cpuProfile: options['cpu-profile'],
      softwareGpu: isSoftware,
      glInfo,
      documentPath: options.document ?? null,
      mutationNodeId: options['mutate-node'] ?? null,
      mutationOpacity: options['mutate-opacity'] ?? null,
      replayAfterMutation: options['replay-after-mutation'],
      gesturePath: options.gesture,
      browserVersion: browser.version(),
      platform: process.platform,
      arch: process.arch,
      bunVersion: Bun.version,
      recordedAt: new Date().toISOString()
    }
    for (const [name, content] of Object.entries({ recording, metrics, environment }))
      await Bun.write(path.join(options.output, `${name}.json`), JSON.stringify(content, null, 2))
    return metrics
  } finally {
    await browser.close()
  }
}
