/**
 * Starts the packaged app from `electron-builder --dir` and checks that the editor comes up:
 * the window opens, the desktop bridge is there, and the app mounts. On Linux CI it runs under
 * `xvfb-run`. Writes `release/smoke.png` for the job's artifacts.
 *
 * The packaged app refuses `--inspect` (an Electron fuse, `scripts/after-pack.cjs`), which
 * Playwright's Electron launcher needs, so the check starts it itself and attaches over the
 * Chrome DevTools port instead.
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { chromium } from '@playwright/test'

/** What the check reads in the editor's window. */
interface EditorPage {
  kalkaNative?: unknown
  document: { getElementById(id: string): { childElementCount: number } | null }
}

const RELEASE = join(import.meta.dirname, '..', 'release-experimental')
const TIMEOUT_MS = 60_000

function executable(): string {
  if (process.env.KALKA_SMOKE_APP) return process.env.KALKA_SMOKE_APP
  const candidates =
    process.platform === 'darwin'
      ? ['mac-arm64', 'mac', 'mac-universal'].map((dir) =>
          join(RELEASE, dir, 'Kalka Experimental.app', 'Contents', 'MacOS', 'Kalka Experimental')
        )
      : process.platform === 'win32'
        ? [join(RELEASE, 'win-unpacked', 'Kalka Experimental.exe')]
        : [join(RELEASE, 'linux-unpacked', 'kalka')]
  const found = candidates.find((path) => existsSync(path))
  if (!found) throw new Error(`No packaged app in ${RELEASE}; run package:dir first`)
  return found
}

// Its own profile, so an installed Kalka's single-instance lock and settings stay out of it.
const profile = `--user-data-dir=${mkdtempSync(join(tmpdir(), 'kalka-smoke-'))}`
// CI runners have no GPU and run as root on Linux.
const extra = process.platform === 'linux' ? ['--no-sandbox', '--disable-gpu'] : []
const child = spawn(executable(), [profile, '--remote-debugging-port=0', ...extra], {
  stdio: ['ignore', 'ignore', 'pipe']
})

/** The DevTools address Chromium prints once it listens. */
const endpoint = await new Promise<string>((resolve, reject) => {
  let output = ''
  const timer = setTimeout(() => reject(new Error(`No DevTools port after ${TIMEOUT_MS} ms:\n${output}`)), TIMEOUT_MS)
  child.stderr.on('data', (chunk: Buffer) => {
    output += chunk.toString()
    const found = /DevTools listening on (ws:\/\/\S+)/.exec(output)?.[1]
    if (found) {
      clearTimeout(timer)
      resolve(found)
    }
  })
  child.once('exit', (code) => reject(new Error(`Kalka exited with ${code}:\n${output}`)))
})

const browser = await chromium.connectOverCDP(endpoint, { timeout: TIMEOUT_MS })
try {
  const deadline = Date.now() + TIMEOUT_MS
  const editor = async () => {
    for (;;) {
      const page = browser.contexts().flatMap((context) => context.pages())[0]
      if (page) return page
      if (Date.now() > deadline) throw new Error('No window opened')
      await new Promise((resolve) => {
        setTimeout(resolve, 250)
      })
    }
  }
  const page = await editor()
  await page.waitForFunction(
    () => {
      // This script is typed for Node; the check runs in the page.
      const page = globalThis as unknown as EditorPage
      return (
        page.kalkaNative !== undefined &&
        (page.document.getElementById('app')?.childElementCount ?? 0) > 0
      )
    },
    undefined,
    { timeout: TIMEOUT_MS }
  )
  // The picture is of the first screen once it can be read, not of the empty frame before it.
  await page.waitForFunction(
    () => {
      const { body } = document as unknown as { body: { innerText: string } }
      return body.innerText.trim().length > 40
    },
    undefined,
    { timeout: TIMEOUT_MS }
  )
  await page.waitForTimeout(3000)
  const picture = await page.screenshot({ path: join(RELEASE, 'smoke.png') })
  const text = await page.evaluate(() => (document as unknown as { body: { innerText: string } }).body.innerText)
  console.log(`First screen, ${picture.length} bytes: ${text.replace(/\s+/g, ' ').slice(0, 300)}`)
  // Kalka Experimental only: a page dragged to the width of a phone settles, and undo restores it.
  if (executable().includes('Experimental')) {
    await page.goto('kalka-app://app/design/smoke')
    await page.waitForFunction(() => Boolean((globalThis as any).kalka?.getStore?.()), undefined, { timeout: TIMEOUT_MS })
    await page.waitForTimeout(3000)
    await page.evaluate(async () => {
      const store = (globalThis as any).kalka.getStore()
      await store.importDOMText(
        '<!doctype html><title>Moka</title><style>body{margin:0;background:#faf5ef}.g{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;padding:48px}.c{background:#fff;padding:24px;height:160px}h1{padding:48px 48px 0;margin:0;font-size:56px}@media(max-width:600px){.g{grid-template-columns:1fr;padding:16px}h1{font-size:28px;padding:16px}}</style><h1>Moka</h1><div class="g"><div class="c">Un</div><div class="c">Deux</div><div class="c">Trois</div></div>',
        { documentName: 'Moka' }
      )
      const [artboard] = store.graph.getChildren(store.state.currentPageId)
      store.select([artboard.id])
      store.zoomToFit()
    })
    await page.waitForTimeout(5000)
    const boxes = () =>
      page.evaluate(() => {
        const { graph, state } = (globalThis as any).kalka.getStore()
        const inside = (id: string): number[][] => {
          const { x, y, width, height, childIds } = graph.getNode(id)
          return [[x, y, width, height].map(Math.round), ...childIds.flatMap(inside)]
        }
        return graph.getChildren(state.currentPageId).flatMap((layer: any) => inside(layer.id)) as number[][]
      })
    const before = await boxes()
    const edge = await page.evaluate(() => {
      const { graph, state } = (globalThis as any).kalka.getStore()
      const [artboard] = graph.getChildren(state.currentPageId)
      const canvas = [...(globalThis as any).document.querySelectorAll('canvas')].filter((one: any) => one.getBoundingClientRect().width > 300).at(-1).getBoundingClientRect()
      return {
        x: canvas.x + (artboard.x + artboard.width) * state.zoom + state.panX,
        y: canvas.y + (artboard.y + artboard.height / 2) * state.zoom + state.panY,
        by: (artboard.width - 390) * state.zoom
      }
    })
    await page.mouse.move(edge.x, edge.y)
    await page.mouse.down()
    await page.mouse.move(edge.x - edge.by, edge.y, { steps: 30 })
    await page.mouse.up()
    await page.waitForTimeout(1500)
    const dragged = await boxes()
    await page.waitForTimeout(2500)
    const later = await boxes()
    await page.screenshot({ path: join(RELEASE, 'smoke.png') })
    await page.evaluate(() => (globalThis as any).kalka.getStore().undoAction())
    await page.waitForTimeout(2500)
    const undone = await boxes()
    const surface = await page.evaluate(() => Boolean((globalThis as any).document.querySelector('[data-kalka-surface]')))
    console.log(`Page dragged to a phone: ${JSON.stringify({ surface, before: before[0], dragged: dragged[0], later: later[0], undone: undone[0] })}`)
    if (Math.abs((dragged[0]?.[2] ?? 0) - 390) > 2) throw new Error('The page was not dragged to 390')
    if (JSON.stringify(dragged) !== JSON.stringify(later)) throw new Error('The dragged page does not settle')
    if (JSON.stringify(undone) !== JSON.stringify(before)) throw new Error('Undo does not restore the page')
  }
  const manifest: unknown = JSON.parse(readFileSync(join(import.meta.dirname, '..', 'package.json'), 'utf8'))
  const version = typeof manifest === 'object' && manifest && 'version' in manifest ? String(manifest.version) : '?'
  console.log(`Kalka ${version} started on ${process.platform}`)
} finally {
  await browser.close().catch(() => undefined)
  child.kill()
}
