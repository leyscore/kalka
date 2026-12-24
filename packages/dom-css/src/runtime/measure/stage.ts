/** Somewhere out of sight, on a live page, to lay a design document out in. */

import { ARTBOARD_CSP } from '#dom-css/export/canvas/markup'
import type { CSSComputeOptions } from '#dom-css/types'

import { answerColorScheme, colorSchemeCSS } from '../color-scheme'
import { offlineCSS, takeOffline } from '../offline'
import { MEASURING_SHEET } from './rules'

/** As wide as a desktop page, for content that does not say how wide its window is. */
const DEFAULT_WIDTH = 1000

/** Animations and transitions would be caught halfway; a design is read at rest. */
const AT_REST_CSS = '*,*::before,*::after{animation:none!important;transition:none!important}'

/**
 * What a page has before its own styles, which come after and can still change it. The default 8px
 * margin of a body would narrow the page. So would a scrollbar, whether the system or the page
 * styles it: the frame is shorter than most pages, and 15px of it would go to the bar.
 */
const BLANK_PAGE_CSS =
  'body{margin:0}html{scrollbar-width:none!important}::-webkit-scrollbar{display:none!important}'

/** Keeps a page off the network, as the canvas that shows it does. */
const OFFLINE_META = `<meta http-equiv="Content-Security-Policy" content="${ARTBOARD_CSP}">`

/**
 * Text that names no font is in Inter, as on the canvas, when HTML is written into a design. A
 * page brought in at its own width keeps the browser's font, as it has where it comes from.
 */
const FRAGMENT_CSS = 'html{font-family:Inter,system-ui,sans-serif}'

/**
 * A window that is hidden or covered draws no frame, so waiting for one could take forever while
 * an agent works behind another app. Reading a measure lays the page out anyway.
 */
const FRAME_PATIENCE_MS = 100

/** Then the page's web fonts are given up on, and it is measured with what it has. */
const FONT_PATIENCE_MS = 4000

/** Waits for `event`, for so long at most. */
async function atMost(milliseconds: number, view: Window, event: Promise<unknown>): Promise<void> {
  let timer = 0
  const patience = new Promise((resolve) => {
    timer = view.setTimeout(resolve, milliseconds)
  })
  await Promise.race([event, patience])
  view.clearTimeout(timer)
}

async function nextFrame({ defaultView: view }: Document): Promise<void> {
  if (!view?.requestAnimationFrame) return
  const frame = new Promise((resolve) => {
    view.requestAnimationFrame(resolve)
  })
  await atMost(FRAME_PATIENCE_MS, view, frame)
}

async function fontsReady(page: Document): Promise<void> {
  const view = page.defaultView
  if (view && 'fonts' in page) await atMost(FONT_PATIENCE_MS, view, page.fonts.ready)
}

/** Pictures and clips a page has with it take no longer than this to say their size. */
const MEDIA_PATIENCE_MS = 1500

/** Waits for pictures and clips to say how large they are, which a box without a size takes. */
async function mediaReady(content: HTMLElement): Promise<void> {
  const view = content.ownerDocument.defaultView
  if (!view) return
  const loading = [
    ...[...content.querySelectorAll('img')].filter((image) => image.src && !image.complete),
    ...[...content.querySelectorAll('video')].filter(
      (video) => video.src || video.querySelector('source')
    )
  ]
  const ready = loading.map(
    (media) =>
      new Promise((resolve) => {
        if ('readyState' in media && media.readyState > 0) resolve(null)
        for (const event of ['load', 'loadedmetadata', 'error'])
          media.addEventListener(event, resolve, { once: true })
      })
  )
  if (ready.length > 0) await atMost(MEDIA_PATIENCE_MS, view, Promise.all(ready))
}

/** Gives a frame the faces the app loaded, for the text set in them. */
function shareFonts(from: Document, to: Document): void {
  if (!('fonts' in from) || !('fonts' in to)) return
  for (const face of from.fonts) {
    if (face.status !== 'loaded') continue
    try {
      to.fonts.add(face)
      // oxlint-disable-next-line kalka/no-silent-catch -- A face a stylesheet declares belongs to its own document.
    } catch {}
  }
}

/** Puts a host far to the left of the page: laid out, but not seen and not in the way. */
function hideFromView(host: HTMLElement, width = DEFAULT_WIDTH): void {
  const style = {
    // The app's color, font and visibility must not get in; text that names no font is in Inter,
    // as in a new artboard.
    all: 'initial',
    'font-family': 'Inter, system-ui, sans-serif',
    position: 'fixed',
    left: '-100000px',
    top: '0',
    width: `${width}px`,
    height: 'auto',
    // With `visibility: hidden`, which is inherited, every layer would come in hidden.
    opacity: '0',
    'pointer-events': 'none',
    contain: 'layout style paint'
  }
  host.style.cssText = Object.entries(style)
    .map((declaration) => declaration.join(': '))
    .join(';')
}

function styleElement(page: Document, cssText: string): HTMLStyleElement {
  const style = page.createElement('style')
  style.textContent = cssText
  return style
}

/**
 * A design is read as it is in light, on any machine, and what is shown offline loads nothing:
 * the elements are looked through where nothing loads yet.
 */
function preparedHTML(page: Document, html: string, offline: boolean | undefined): string {
  if (!offline && !html.includes('color-scheme')) return html
  const read = page.implementation.createHTMLDocument('')
  read.body.innerHTML = html
  answerColorScheme(read.body, 'light')
  if (offline) takeOffline(read.body)
  return read.body.innerHTML
}

function contentElement(page: Document, html: string): HTMLElement {
  const content = page.createElement('div')
  content.innerHTML = html
  return content
}

/**
 * Puts content in a box the size of the layer it is written into, for absolute roots to be placed
 * in, and gives it the text styles of that layer. Without a layer, it stays on its own.
 */
function contained(
  content: HTMLElement,
  { container, width: windowWidth = DEFAULT_WIDTH }: Pick<Scene, 'container' | 'width'>
): HTMLElement {
  if (!container) return content
  const { width, height, style } = container
  // Roots in the flow have the room they have without a layer, unless its style says how much.
  content.style.width = `${windowWidth}px`
  for (const [property, value] of Object.entries(style)) content.style.setProperty(property, value)
  const box = content.ownerDocument.createElement('div')
  box.style.cssText = `position:relative;width:${width}px;height:${height}px`
  box.append(content)
  return box
}

/** What to lay out: markup, its stylesheet, how wide its window is, and the layer it goes into. */
export interface Scene {
  html: string
  cssText: string
  width: number | undefined
  /** HTML for a design, rather than a page brought in whole. */
  fragment?: boolean
  container: CSSComputeOptions['container']
  offline?: boolean
}

/** Lays a scene out, hands its content over to be read, and clears it all away. */
export type Stage = <Result>(
  page: Document,
  scene: Scene,
  read: (content: HTMLElement) => Result
) => Promise<Result>

/** In a shadow root of the page itself: cheap, though its viewport is the page's. */
export const inShadowRoot: Stage = async (page, { html, cssText, width, container }, read) => {
  const host = page.createElement('div')
  hideFromView(host, width)
  const content = contentElement(page, html)
  const shadow = host.attachShadow({ mode: 'open' })
  shadow.append(styleElement(page, cssText), contained(content, { container, width }))
  page.body.append(host)
  try {
    await nextFrame(page)
    return read(content)
  } finally {
    host.remove()
  }
}

/** In a frame: a page of its own, with its own viewport, body and fonts. */
export const inFrame: Stage = async (page, scene, read) => {
  const { html, width, container, fragment, offline } = scene
  const cssText = colorSchemeCSS(scene.cssText, 'light')
  const frame = page.createElement('iframe')
  hideFromView(frame, width)
  page.body.append(frame)
  try {
    const inside = frame.contentDocument
    if (!inside) throw new TypeError('Browser CSS runtime could not create iframe document')
    inside.open()
    inside.write(
      `<!doctype html><html><head>${offline ? OFFLINE_META : ''}<style>${BLANK_PAGE_CSS}${fragment ? FRAGMENT_CSS : ''}</style></head><body></body></html>`
    )
    inside.close()

    const atRest = styleElement(inside, AT_REST_CSS)
    atRest.setAttribute(MEASURING_SHEET, '')
    inside.head.append(styleElement(inside, offline ? offlineCSS(cssText) : cssText), atRest)
    shareFonts(page, inside)
    const content = contentElement(inside, preparedHTML(inside, html, offline))
    inside.body.append(contained(content, { container, width }))

    // A fallback font sizes boxes and wraps lines as the page never does. Fonts only start to
    // load once some text needs them, so this has it laid out before waiting.
    void content.getBoundingClientRect()
    await Promise.all([fontsReady(inside), offline && mediaReady(content)])
    await nextFrame(inside)
    return read(content)
  } finally {
    frame.remove()
  }
}
