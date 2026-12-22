import { onScopeDispose, watch, type Ref } from 'vue'

import { LAYER_ID_ATTR } from '@kalka/dom-css/export'
import {
  keepsWrittenHTML,
  layerPath,
  writtenSource,
  writtenWindowHeight,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { playClips } from '#vue/canvas/dom-scene/clips'
import { writtenPage } from '#vue/canvas/dom-scene/written'

/**
 * A presented screen kept as it was written, played from its own code: hovers, animations and
 * all. It lives in the presenter's shadow root, so what a page asks of its window and its root
 * element is answered here for the screen's own size.
 */

/** The page starts from the browser's own styles, as it does in a window. */
const HOST_CSS = ':host{all:initial;display:block}'

/** Whether a screen is all there in its code: a clip is held by its layer alone. */
export function playsFromCode(graph: SceneGraph, screen: SceneNode | undefined): boolean {
  if (!screen?.written || !keepsWrittenHTML() || !writtenSource(screen.written)) return false
  return [screen, ...graph.flattenTree(screen.id).map(({ node }) => node)].every((node) =>
    node.fills.every((fill) => fill.type !== 'VIDEO')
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

/** The page's elements in `mount`, its lengths in `rem` being of a root `rem` pixels tall. */
function drawPage(
  graph: SceneGraph,
  screen: SceneNode,
  mount: HTMLElement,
  rem: number
): HTMLElement | null {
  const doc = mount.ownerDocument
  const written = writtenPage(graph, screen, doc, { in: 'presenter', rem })
  if (!written) return null
  const { page, root } = written
  for (const element of page.querySelectorAll(`[${LAYER_ID_ATTR}]`)) {
    const id = element.getAttribute(LAYER_ID_ATTR) ?? ''
    element.setAttribute('data-layer', id === screen.id ? '' : layerPath(graph, screen.id, id))
    element.removeAttribute(LAYER_ID_ATTR)
  }
  const html = doc.adoptNode(page.documentElement)
  html.style.setProperty('display', 'block')
  html.style.setProperty('width', `${screen.width}px`)
  // A page paints its whole window; here its own box is all it paints.
  if (root === page.body || root.localName === 'body')
    html.querySelector('body')?.style.setProperty('min-height', `${screen.height}px`)
  mount.replaceChildren(html)
  return html
}

function show(graph: SceneGraph, screen: SceneNode, mount: HTMLElement): boolean {
  const doc = mount.ownerDocument
  const view = doc.defaultView
  if (!view) return false
  const size = windowOf(doc, screen.width, writtenWindowHeight(screen.width))
  const settle = (html: HTMLElement) => {
    for (const style of html.querySelectorAll('style'))
      if (style.sheet) settleRules(style.sheet.cssRules, size.matches, view as typeof globalThis)
  }
  try {
    const usual = 16
    const html = drawPage(graph, screen, mount, usual)
    if (!html) return false
    settle(html)
    const rem = Number.parseFloat(view.getComputedStyle(html).fontSize)
    if (rem > 0 && rem !== usual) {
      const again = drawPage(graph, screen, mount, rem)
      if (again) settle(again)
    }
    playClips(mount)
    return true
  } finally {
    size.close()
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
 * Plays in `container` the page `screen` gives, with the graph its layers are in, again each time
 * that changes, and nothing while it gives none.
 */
export function useWrittenScreen(
  container: Readonly<Ref<HTMLElement | null>>,
  screen: () => { graph: SceneGraph; node: SceneNode } | null
): void {
  let remove: (() => void) | null = null

  function draw(): void {
    remove?.()
    remove = null
    const shown = screen()
    const shadow = container.value?.getRootNode()
    if (!shown || !container.value || !(shadow && 'adoptedStyleSheets' in shadow)) return
    const root = shadow as ShadowRoot
    const doc = container.value.ownerDocument
    const mount = doc.createElement('div')
    const usual = root.adoptedStyleSheets
    const sheet = new (doc.defaultView ?? window).CSSStyleSheet()
    sheet.replaceSync(HOST_CSS)
    root.adoptedStyleSheets = [sheet]
    container.value.append(mount)
    mount.addEventListener('click', stay)
    mount.addEventListener('submit', stay)
    remove = () => {
      mount.remove()
      root.adoptedStyleSheets = usual
    }
    if (!show(shown.graph, shown.node, mount)) remove()
  }

  watch([container, screen], draw, { flush: 'post', immediate: true })
  onScopeDispose(() => remove?.())
}
