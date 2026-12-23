import { presentationStart, sameBreakpoint } from '@kalka/core/editor'
import { responsiveArtboards, responsivePrimaryOf, type SceneGraph } from '@kalka/scene-graph'

import { deliverFile } from '@/app/document/export/deliver'
import type { EditorStore } from '@/app/editor/active-store'

import {
  buildClientPrototype,
  renderPrototypeScreen,
  type ClientPrototype
} from './share/prototype'

/**
 * The page's prototype as one HTML file that opens in any browser, offline: every screen as it
 * exports, and a few lines of script that follow the same links a client link plays, with Back.
 * A breakpoint screen's links go to the same breakpoint of the screen they name.
 */

/** Links from a breakpoint screen lead to the destination's breakpoint of the same width. */
function atSameWidth(graph: SceneGraph, prototype: ClientPrototype): ClientPrototype {
  const links = prototype.links.map((link) => {
    if (link.target.kind !== 'screen') return link
    const to = graph.getNode(link.target.id)
    if (!to) return link
    const id = sameBreakpoint(graph, link.screen, to).id
    return { ...link, target: { kind: 'screen' as const, id } }
  })
  return { ...prototype, links }
}

/** For each screen, the screens of its responsive group that were exported, with their widths. */
function screenSizes(
  graph: SceneGraph,
  prototype: ClientPrototype
): Record<string, { id: string; width: number }[]> {
  const exported = new Set(prototype.screens.map((screen) => screen.id))
  const sizes: Record<string, { id: string; width: number }[]> = {}
  for (const screen of prototype.screens) {
    const node = graph.getNode(screen.id)
    const primary = node ? responsivePrimaryOf(graph, node) : undefined
    if (!primary) continue
    const group = responsiveArtboards(graph, primary.id)
      .filter((artboard) => exported.has(artboard.id))
      .map((artboard) => ({ id: artboard.id, width: artboard.width }))
    if (group.length > 1) sizes[screen.id] = group
  }
  return sizes
}

/**
 * Plays the prototype: each screen in a frame of its width, its links clickable. A screen with
 * tablet and phone versions shows the narrowest one still as wide as the window, and switches
 * when the window is resized.
 */
const PLAYER = `
const data = JSON.parse(document.getElementById('kalka-prototype').textContent)
const screens = new Map(data.screens.map((screen) => [screen.id, screen]))
const frame = document.getElementById('kalka-screen')
const history = []
let current = null
function fit(id) {
  const group = (data.sizes || {})[id]
  if (!group) return id
  const wide = group.filter((size) => size.width >= window.innerWidth)
  const pick = wide.length > 0 ? wide[wide.length - 1] : group[0]
  return pick.id
}
function show(target, back) {
  const id = fit(target)
  const screen = screens.get(id)
  if (!screen) return
  if (current && !back) history.push(current)
  current = id
  frame.style.width = screen.width + 'px'
  frame.style.height = screen.height + 'px'
  const fonts = '<style>' + data.fonts + '</style>'
  // A page written by hand may have no head of its own to close.
  const head = screen.html.indexOf('</head>')
  frame.srcdoc = head < 0 ? screen.html + fonts : screen.html.slice(0, head) + fonts + screen.html.slice(head)
  document.title = screen.name + ' – ' + data.name
  window.scrollTo(0, 0)
}
function go(target) {
  if (target.kind === 'screen') show(target.id)
  else if (target.kind === 'back') { const previous = history.pop(); if (previous) show(previous, true) }
  else if (target.kind === 'url') window.open(target.url, '_blank', 'noopener')
}
frame.addEventListener('load', () => {
  const page = frame.contentDocument
  if (!page) return
  frame.style.height = Math.max(page.documentElement.scrollHeight, 1) + 'px'
  // Links and forms of the page itself lead out of the prototype.
  page.addEventListener('click', (event) => {
    if (event.target.closest('a[href], area[href]')) event.preventDefault()
  }, true)
  page.addEventListener('submit', (event) => event.preventDefault(), true)
  for (const link of data.links) {
    if (link.screen !== current) continue
    const layer = page.querySelector('[data-kalka-node-id="' + CSS.escape(link.node) + '"]')
    if (!layer) continue
    layer.style.cursor = 'pointer'
    layer.addEventListener('click', (event) => {
      event.preventDefault()
      event.stopPropagation()
      go(link.target)
    })
  }
})
document.addEventListener('keydown', (event) => {
  if (event.key === 'Backspace' || (event.altKey && event.key === 'ArrowLeft')) go({ kind: 'back' })
})
let resizing = 0
window.addEventListener('resize', () => {
  clearTimeout(resizing)
  resizing = setTimeout(() => {
    if (current && fit(current) !== current) show(current, true)
  }, 150)
})
show(data.start)
`

function escapeHTML(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

/** The prototype as a standalone page. */
export function prototypePage(
  prototype: ClientPrototype & { sizes?: Record<string, { id: string; width: number }[]> }
): string {
  // `<` never appears raw, so no screen can close the data script early.
  const json = JSON.stringify(prototype).replaceAll('<', '\\u003c')
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="Kalka">
<title>${escapeHTML(prototype.name)}</title>
<style>
html, body { margin: 0; background: #1e1e1e; }
body { min-height: 100vh; overflow: auto; }
#kalka-screen { display: block; margin: 0 auto; border: 0; background: #fff; }
</style>
</head>
<body>
<iframe id="kalka-screen" title="${escapeHTML(prototype.name)}"></iframe>
<script type="application/json" id="kalka-prototype">${json}</script>
<script>${PLAYER}</script>
</body>
</html>
`
}

/** Saves the page shown as a clickable HTML prototype; false when there is no screen or it was cancelled. */
export async function exportPrototypeHTML(store: EditorStore): Promise<boolean> {
  const pageId = store.state.currentPageId
  const name = store.state.documentName || 'Prototype'
  const built = await buildClientPrototype({
    graph: store.graph,
    pageId,
    name,
    start: presentationStart(store.graph, pageId, []),
    render: renderPrototypeScreen
  })
  if (!built) return false
  const linked = atSameWidth(store.graph, built)
  const page = prototypePage({ ...linked, sizes: screenSizes(store.graph, linked) })
  return deliverFile({
    name: `${name} prototype.html`,
    type: { label: 'HTML', extension: 'html', mime: 'text/html' },
    content: page
  })
}
