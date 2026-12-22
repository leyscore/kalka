import { onScopeDispose, shallowRef, watch, type Ref } from 'vue'

import { HTML_TAG_RESET_CSS, LAYER_ID_ATTR } from '@kalka/dom-css/export'
import {
  keepsWrittenHTML,
  layerPath,
  writtenSource,
  writtenWindowHeight,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { playClip } from '#vue/canvas/dom-scene/clips'
import { writtenPage } from '#vue/canvas/dom-scene/written'

import { LIVE_ATTR, patchNode } from './patch'

/**
 * A presented screen kept as it was written, played from its own code: hovers, animations and
 * all. It lives in the presenter's shadow root, so what a page asks of its window and its root
 * element is answered here for the screen's own size.
 */

/**
 * The page starts from the browser's own styles, as it does in a window; a control among it, drawn
 * from its layers, from theirs.
 */
const HOST_CSS = `:host{all:initial;display:block}[${LIVE_ATTR}]{*,*::before,*::after{box-sizing:border-box}${HTML_TAG_RESET_CSS}}`

/** Whether a screen has code to be played from. */
export function playsFromCode(screen: SceneNode | undefined): boolean {
  return !!screen?.written && keepsWrittenHTML() && !!writtenSource(screen.written)
}

/** A screen to play, with the graph its layers are in. */
export interface PlayedScreen {
  graph: SceneGraph
  node: SceneNode
  /** The page is to look as it does for someone whose system is dark. */
  dark: boolean
  /** Paths of the layers drawn by a control that runs, in place of their elements. */
  controls: readonly string[]
  /** Paths of the layers that play a clip behind what is in them. */
  clips: readonly string[]
}

/** The places of a played page that something else draws in, by the path of their layer. */
export type LivePlaces = ReadonlyMap<string, HTMLElement>

const LIGHT_OR_DARK = /\(\s*prefers-color-scheme\s*:\s*(light|dark)\s*\)/gi

/** A media query as a dark system answers its question about colors. */
function askedInTheDark(query: string): string {
  return query.replace(LIGHT_OR_DARK, (_asked, scheme: string) =>
    scheme.toLowerCase() === 'dark' ? '(min-width: 0px)' : '(max-width: 0px)'
  )
}

/** Answers media queries as a window of this size does, which the presenter's own is not. */
function windowOf(doc: Document, width: number, height: number) {
  const frame = doc.createElement('iframe')
  Object.assign(frame.style, {
    position: 'fixed',
    visibility: 'hidden',
    border: '0',
    width: `${width}px`,
    height: `${height}px`
  })
  doc.body.append(frame)
  return {
    matches: (query: string) => frame.contentWindow?.matchMedia(query).matches ?? false,
    close: () => frame.remove()
  }
}

/** Settles in a style sheet what it asks of the window and the root element. */
function settleRules(
  rules: CSSRuleList,
  matches: (query: string) => boolean,
  view: typeof globalThis
): void {
  for (const rule of rules) {
    if (rule instanceof view.CSSMediaRule)
      rule.media.mediaText = matches(rule.media.mediaText) ? 'all' : 'not all'
    // The root of a shadow tree is no element, so `:root` finds none there.
    if (rule instanceof view.CSSStyleRule && rule.selectorText.includes(':root'))
      rule.selectorText = rule.selectorText.replaceAll(':root', 'html')
    if ('cssRules' in rule && rule.cssRules instanceof view.CSSRuleList)
      settleRules(rule.cssRules, matches, view)
  }
}

const layerElement = (page: ParentNode, path: string) =>
  page.querySelector<HTMLElement>(`[data-layer="${CSS.escape(path)}"]`)

/** Makes the places controls and clips are drawn in. */
function openPlaces(page: Document, { controls, clips }: PlayedScreen): void {
  const place = (path: string) => {
    const element = page.createElement('span')
    element.setAttribute(LIVE_ATTR, path)
    element.style.display = 'contents'
    return element
  }
  for (const path of controls) layerElement(page, path)?.replaceWith(place(path))
  for (const path of clips) {
    let element = layerElement(page, path)
    if (!element || element.localName === 'video') continue
    if (element.localName === 'img') {
      // A picture holds nothing: a box of its size and style does.
      const box = page.createElement('div')
      for (const name of ['class', 'id', 'style', 'data-layer']) {
        const value = element.getAttribute(name)
        if (value !== null) box.setAttribute(name, value)
      }
      element.replaceWith(box)
      element = box
    }
    // The clip plays behind what is in the layer, in a stacking context of its own.
    element.style.isolation = 'isolate'
    const behind = place(path)
    behind.style.borderRadius = 'inherit'
    element.append(behind)
  }
}

/** The page's own elements, its lengths in `rem` being of a root `rem` pixels tall. */
function pageElement(screen: PlayedScreen, doc: Document, rem: number): HTMLElement | null {
  const { graph, node } = screen
  const written = writtenPage(graph, node, doc, { in: 'presenter', rem })
  if (!written) return null
  const { page, root } = written
  for (const element of page.querySelectorAll(`[${LAYER_ID_ATTR}]`)) {
    const id = element.getAttribute(LAYER_ID_ATTR) ?? ''
    element.setAttribute('data-layer', id === node.id ? '' : layerPath(graph, node.id, id))
    element.removeAttribute(LAYER_ID_ATTR)
  }
  openPlaces(page, screen)
  const html = page.documentElement
  html.style.setProperty('display', 'block')
  html.style.setProperty('width', `${node.width}px`)
  // A page paints its whole window; here its own box is all it paints.
  if (root === page.body || root.localName === 'body')
    html.querySelector('body')?.style.setProperty('min-height', `${node.height}px`)
  return doc.adoptNode(html)
}

/** Plays a page in `mount`, and brings it to what the screen becomes. */
class PagePlayer {
  /** What the page asked its window when it was drawn; another answer draws it again. */
  private window = ''
  private rem = 16
  private readonly started = new WeakSet<HTMLVideoElement>()

  constructor(
    private readonly mount: HTMLElement,
    private readonly view: Window & typeof globalThis
  ) {}

  /** False when the engine cannot read the page. */
  show(screen: PlayedScreen): boolean {
    const { mount, view } = this
    const { width, height } = screen.node
    const next = [width, height, screen.dark].join(' ')
    if (next !== this.window) mount.replaceChildren()
    this.window = next
    const size = windowOf(mount.ownerDocument, width, writtenWindowHeight(width))
    const matches = (query: string) =>
      size.matches(screen.dark ? askedInTheDark(query) : query)
    try {
      if (!this.draw(screen, matches)) return false
      const html = mount.firstElementChild
      const rem = html ? Number.parseFloat(view.getComputedStyle(html).fontSize) : 0
      if (rem > 0 && rem !== this.rem) {
        this.rem = rem
        mount.replaceChildren()
        this.draw(screen, matches)
      }
    } finally {
      size.close()
    }
    for (const clip of mount.querySelectorAll('video')) {
      if (this.started.has(clip) || clip.closest(`[${LIVE_ATTR}]`)) continue
      this.started.add(clip)
      playClip(clip)
    }
    return true
  }

  private draw(screen: PlayedScreen, matches: (query: string) => boolean): boolean {
    const { mount, view } = this
    const html = pageElement(screen, mount.ownerDocument, this.rem)
    if (!html) return false
    if (screen.dark) html.style.colorScheme = 'dark'
    const shown = mount.firstElementChild
    if (shown) patchNode(shown, html)
    else mount.append(html)
    for (const style of mount.querySelectorAll('style'))
      if (style.sheet) settleRules(style.sheet.cssRules, matches, view)
    return true
  }

  places(): LivePlaces {
    const places = [...this.mount.querySelectorAll<HTMLElement>(`[${LIVE_ATTR}]`)]
    return new Map(places.map((place) => [place.getAttribute(LIVE_ATTR) ?? '', place]))
  }
}

/** A click on a link or a form's button does what the prototype says, and never leaves it. */
function stay(event: Event): void {
  const links = event
    .composedPath()
    .some((target) => 'matches' in target && (target as Element).matches('a[href], area[href]'))
  if (event.type === 'submit' || links) event.preventDefault()
}

/**
 * Plays in `container` the page `screen` gives, again each time that changes, and nothing while it
 * gives none. Returns the places in it that controls and clips are drawn in.
 */
export function useWrittenScreen(
  container: Readonly<Ref<HTMLElement | null>>,
  screen: () => PlayedScreen | null
): Readonly<Ref<LivePlaces>> {
  const places = shallowRef<LivePlaces>(new Map())
  let playing: { player: PagePlayer; close: () => void } | null = null

  function close(): void {
    playing?.close()
    playing = null
    if (places.value.size > 0) places.value = new Map()
  }

  function open(container: HTMLElement) {
    const root = container.getRootNode()
    const doc = container.ownerDocument
    const view = doc.defaultView as (Window & typeof globalThis) | null
    if (!view || !(root instanceof view.ShadowRoot)) return null
    const mount = doc.createElement('div')
    const usual = root.adoptedStyleSheets
    const sheet = new view.CSSStyleSheet()
    sheet.replaceSync(HOST_CSS)
    root.adoptedStyleSheets = [sheet]
    container.append(mount)
    mount.addEventListener('click', stay)
    mount.addEventListener('submit', stay)
    return {
      player: new PagePlayer(mount, view),
      close: () => {
        mount.remove()
        root.adoptedStyleSheets = usual
      }
    }
  }

  function draw(): void {
    const shown = screen()
    if (!shown || !container.value) return close()
    playing ??= open(container.value)
    if (!playing?.player.show(shown)) return close()
    places.value = playing.player.places()
  }

  watch([container, screen], draw, { flush: 'post', immediate: true })
  onScopeDispose(close)
  return places
}
