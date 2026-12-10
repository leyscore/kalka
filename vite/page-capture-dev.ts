// Serves the page capture (`vite/page-capture.ts`) from the development server, with Playwright's
// Chromium, as the demo site's Worker serves it with Cloudflare's Browser Run.

import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import type { Plugin } from 'vite'

import {
  CAPTURE_VIEWPORT,
  capturePage,
  PAGE_CAPTURE_PATH,
  type CaptureBrowser
} from './page-capture'
import { headersOf } from './page-reader'

/** Builds the page capture once, with Bun, which the development server may not run in. */
function developmentScript(root: string): () => Promise<string> {
  let built: string | null = null
  return async () => {
    if (built !== null) return built
    const dir = mkdtempSync(join(tmpdir(), 'kalka-page-capture-'))
    const file = join(dir, 'page-capture.js')
    try {
      const run = spawnSync('bun', [join(root, 'extension', 'scripts', 'page-capture.ts'), file], {
        encoding: 'utf8'
      })
      if (run.status !== 0) throw new Error(run.stderr || 'The page capture did not build.')
      built = readFileSync(file, 'utf8')
      return built
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
}

/** Serves the page capture from the development server with Playwright's Chromium. */
export function pageCapturePlugin(): Plugin {
  const open = async (): Promise<CaptureBrowser> => {
    const { chromium } = await import('@playwright/test')
    // Playwright's own Chromium when it is installed, the Chrome on this machine otherwise.
    const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }))
    const context = await browser.newContext({ viewport: CAPTURE_VIEWPORT })
    return {
      newTab: () => context.newPage(),
      close: () => browser.close()
    }
  }
  return {
    name: 'kalka-page-capture',
    apply: 'serve',
    configureServer(server) {
      // The config is bundled elsewhere before it runs: the script is found from the root.
      const script = developmentScript(server.config.root)
      server.middlewares.use(PAGE_CAPTURE_PATH, (incoming, outgoing) => {
        const url = new URL(incoming.originalUrl ?? incoming.url ?? '/', 'http://localhost')
        const request = new Request(url, {
          method: incoming.method,
          headers: headersOf(incoming.headers)
        })
        void capturePage(request, open, script).then(async (response) => {
          outgoing.statusCode = response.status
          for (const [name, value] of response.headers) outgoing.setHeader(name, value)
          outgoing.end(Buffer.from(await response.arrayBuffer()))
          return undefined
        })
      })
    }
  }
}
