// Copies a whole page for Kalka's Open from a URL the way Kalka Snapshot copies a page's body: the
// page as its scripts built it, with the styles the browser computed. The desktop app runs it in a
// hidden window and the demo site's Worker in a headless browser, both at a desktop width; each
// drives it through `extension/src/page/protocol.ts`. Built on its own by
// `extension/scripts/page-capture.ts`: it is never part of the extension that ships.
import { captureElement } from '../content/capture'
import { inlineFonts } from '../content/fonts'
import { readHiddenSheets } from '../content/hidden-sheets'
import { inlineImages } from '../content/images'
import { takeShots } from '../content/shots'
import { clearOverlays } from './overlays'
import { PAGE_CAPTURE_GLOBAL, type PageCaptureResult, type PageCaptureState } from './protocol'
import { settleAnimations } from './settle'

/** How far down the page is scrolled to wake what loads on sight, and for how long at most. */
const MAX_SCROLL_PX = 40_000
const MAX_SCROLL_MS = 15_000
/** How long each stop of the scroll waits for what came into view. */
const SCROLL_PAUSE_MS = 120
/** The network counts as quiet once no file started loading for this long, waited for at most… */
const QUIET_MS = 600
const MAX_QUIET_MS = 8_000
/** How long pictures are given to decode: one the page never loads would never decode. */
const MAX_DECODE_MS = 4_000
/** …and the page's entrance animations are given this long to end. */
const SETTLE_MS = 1_200

interface PageCapture {
  start: () => void
  poll: () => PageCaptureState
  shot: (url: string | null) => void
}

declare global {
  interface Window {
    [PAGE_CAPTURE_GLOBAL]?: PageCapture
  }
}

async function wait(ms: number): Promise<void> {
  await new Promise<void>((resolve) => {
    setTimeout(resolve, ms)
  })
}

async function nextFrame(): Promise<void> {
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  })
}

/** Waits until no file has started loading for a while. */
async function networkQuiet(): Promise<void> {
  const start = performance.now()
  let seen = performance.getEntriesByType('resource').length
  let quietSince = performance.now()
  while (performance.now() - start < MAX_QUIET_MS) {
    await wait(100)
    const count = performance.getEntriesByType('resource').length
    if (count !== seen) {
      seen = count
      quietSince = performance.now()
    } else if (performance.now() - quietSince >= QUIET_MS) return
  }
}

/**
 * Scrolls down the page and back, so what it loads or shows only on sight (lazy pictures,
 * entrance animations) is there, then waits for its files, fonts and pictures.
 */
async function wakeWholePage(): Promise<void> {
  const start = performance.now()
  const step = Math.max(200, Math.round(innerHeight * 0.8))
  for (let top = step; ; top += step) {
    const end = Math.min(document.documentElement.scrollHeight, MAX_SCROLL_PX)
    if (top >= end + step || performance.now() - start > MAX_SCROLL_MS) break
    window.scrollTo({ left: 0, top, behavior: 'instant' })
    await wait(SCROLL_PAUSE_MS)
  }
  window.scrollTo({ left: 0, top: 0, behavior: 'instant' })
  await networkQuiet()
  await document.fonts.ready
  await Promise.race([
    Promise.all(Array.from(document.images, (image) => image.decode().catch(() => null))),
    wait(MAX_DECODE_MS)
  ])
  await wait(SETTLE_MS)
  await nextFrame()
}

/** The page lays out as on a screen whose scrollbars take no room, as on a Mac. */
function hideScrollbars(): void {
  const style = document.createElement('style')
  style.textContent = 'html{scrollbar-width:none}'
  document.head.append(style)
}

function create(): PageCapture {
  let state: PageCaptureState = { state: 'working' }
  let answer: ((url: string | null) => void) | null = null

  /** A picture of the screen, which the host takes when the next poll asks it for one. */
  const shoot = () =>
    new Promise<string>((resolve, reject) => {
      answer = (url) => {
        answer = null
        state = { state: 'working' }
        if (url) resolve(url)
        else reject(new Error('The page could not be pictured.'))
      }
      state = { state: 'shot' }
    })

  async function run(): Promise<PageCaptureResult> {
    hideScrollbars()
    // What covers the page goes before the scroll, which a modal's lock would stop, and again
    // after it, for the banners and pop-ups that come late or on scrolling.
    clearOverlays()
    await wakeWholePage()
    clearOverlays()
    // The page at rest, not the frame its animations happened to be at.
    settleAnimations()
    await nextFrame()
    await readHiddenSheets()
    // Canvases drawn with WebGL keep their pixels to themselves: the screen gives them.
    const shots = await takeShots(document.body, shoot, undefined, { backdrop: false }).catch(
      () => undefined
    )
    const capture = captureElement(document.body, 'kalka', { shots })
    // The page reads its own files, and the others it is allowed to: the rest stay links, for the
    // app to read.
    const html = await inlineImages(await inlineFonts(capture.html))
    return { html, url: location.href, layers: capture.layers, images: capture.images }
  }

  return {
    start() {
      void (async () => {
        try {
          state = { state: 'done', result: await run() }
        } catch (error) {
          state = {
            state: 'failed',
            message: error instanceof Error ? error.message : String(error)
          }
        }
      })()
    },
    poll: () => state,
    shot(url) {
      answer?.(url)
    }
  }
}

window[PAGE_CAPTURE_GLOBAL] ??= create()
