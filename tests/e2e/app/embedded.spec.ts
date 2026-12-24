import { createServer, type Server } from 'node:http'

import { expect, test, type Page } from '@playwright/test'

import { exportFigFile } from '@kalka/core/io/formats/fig'
import { SceneGraph } from '@kalka/scene-graph'

/** Where the site runs when it is written; the app takes files from there in development. */
const SITE_PORT = 8788

/** A page of the site: it embeds the app, and `hand` gives it a file and returns its answer. */
const sitePage = (app: string) => `<!doctype html>
<body style="margin: 0"><iframe style="border: 0; width: 100vw; height: 100vh"></iframe><script>
  const app = ${JSON.stringify(app)}
  const frame = document.querySelector('iframe')
  const next = (types) => new Promise((resolve) => {
    addEventListener('message', function listen({ data, origin }) {
      if (origin !== new URL(app).origin || !types.includes(data?.type)) return
      removeEventListener('message', listen)
      resolve(data)
    })
  })
  const ready = next(['kalka:ready'])
  frame.src = app
  window.hand = async (name, bytes) => {
    await ready
    const answer = next(['kalka:opened', 'kalka:open-failed'])
    const file = new File([new Uint8Array(bytes)], name)
    frame.contentWindow.postMessage({ type: 'kalka:open-file', file }, new URL(app).origin)
    return answer
  }
</script></body>`

/** A site drawn as one tall artboard. */
async function tallSite(): Promise<Uint8Array> {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const home = graph.createNode('FRAME', page.id, { name: 'Home', width: 1440, height: 9000 })
  graph.createNode('RECTANGLE', home.id, { name: 'Header', width: 1440, height: 80 })
  return exportFigFile(graph)
}

let site: Server

// A real server: the browser keeps a page made up by the test from embedding one on this machine.
test.beforeAll(async ({ baseURL }) => {
  const app = new URL('/?test&handoff=1', baseURL).href
  site = createServer((_, response) => {
    response.setHeader('Content-Type', 'text/html')
    response.end(sitePage(app))
  })
  await new Promise<void>((resolve) => {
    site.listen(SITE_PORT, 'localhost', resolve)
  })
})

test.afterAll(() => {
  site.close()
})

test.beforeEach(async ({ page }) => {
  await page.goto(`http://localhost:${SITE_PORT}/`)
})

/** Has the page of the site hand the app a file; its answer. */
const handOver = (page: Page, name: string, bytes: Uint8Array): Promise<unknown> =>
  page.evaluate(`hand(${JSON.stringify(name)}, [${bytes.join(',')}])`)

test('a page that embeds the app learns when its design shows, from the top', async ({ page }) => {
  expect(await handOver(page, 'site.fig', await tallSite())).toEqual({
    type: 'kalka:opened',
    name: 'site.fig'
  })

  const view = await page.frames()[1]?.evaluate(() => {
    const { zoom, panY } = window.kalka?.getStore?.().state ?? { zoom: 0, panY: 0 }
    return { zoom, panY }
  })
  // Whole, the artboard would be shown at under 10 %.
  expect(view?.zoom).toBeGreaterThan(0.3)
  expect(view?.panY).toBeGreaterThanOrEqual(0)
})

test('it also learns that a file could not be opened', async ({ page }) => {
  const answer = await handOver(page, 'site.fig', new TextEncoder().encode('not a design'))
  expect(answer).toEqual({ type: 'kalka:open-failed' })
})
