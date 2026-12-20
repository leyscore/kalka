import { uniq } from 'es-toolkit'

import { renderNodesToHTML } from '@kalka/core/io'
import type { PrototypeAction, SceneGraph, SceneNode } from '@kalka/scene-graph'

import { sharedTuning, type SharedTuning } from './tuning'

/**
 * A page's prototype as a client link serves it (`server/src/client-link.ts`): each screen, a
 * top-level frame, drawn as a standalone HTML page with every element marked with its layer,
 * and where a click on a layer goes. The client's browser has no Kalka, so this is all it gets:
 * the page clicks through screens, goes back, opens web addresses, and pins comments to a screen.
 */

export interface ClientScreen {
  id: string
  name: string
  width: number
  height: number
  html: string
}

export type ClientLinkTarget =
  | { kind: 'screen'; id: string }
  | { kind: 'back' }
  | { kind: 'url'; url: string }

export interface ClientLink {
  screen: string
  node: string
  target: ClientLinkTarget
}

export interface ClientPrototype {
  version: 1
  name: string
  pageId: string
  start: string
  screens: ClientScreen[]
  links: ClientLink[]
  /** Font faces every screen uses, sent once rather than in each screen. */
  fonts: string
  tuning: SharedTuning | null
}

/** The most screens a link carries, as the server accepts. */
export const MAX_CLIENT_SCREENS = 200

/** Screens whose tops are closer than this read as one row, left to right. */
const ROW_TOLERANCE = 160

/** The page's screens: its visible top-level frames, in reading order (rows, then left to right). */
export function prototypeScreens(graph: SceneGraph, pageId: string): SceneNode[] {
  const frames = graph
    .getChildren(pageId)
    .filter((node) => node.visible && (node.type === 'FRAME' || node.type === 'COMPONENT'))
  return frames
    .toSorted((a, b) => (Math.abs(a.y - b.y) > ROW_TOLERANCE ? a.y - b.y : a.x - b.x))
    .slice(0, MAX_CLIENT_SCREENS)
}

/** The screen a layer belongs to: the top-level frame above it, among `screens`. */
function screenOf(graph: SceneGraph, nodeId: string, screens: ReadonlySet<string>): string | null {
  let current: SceneNode | undefined = graph.getNode(nodeId)
  while (current) {
    if (screens.has(current.id)) return current.id
    current = current.parentId ? graph.getNode(current.parentId) : undefined
  }
  return null
}

const SAFE_URL = /^https?:\/\//i

/** Where an action leads in a page that only changes screens, or null for what it cannot do. */
function targetOf(
  graph: SceneGraph,
  action: PrototypeAction,
  screens: ReadonlySet<string>
): ClientLinkTarget | null {
  if (action.type === 'BACK' || action.type === 'CLOSE') return { kind: 'back' }
  if (action.type === 'URL')
    return SAFE_URL.test(action.url) ? { kind: 'url', url: action.url } : null
  if (action.type !== 'NODE' || !action.destinationId) return null
  if (action.navigation === 'SCROLL_TO' || action.navigation === 'CHANGE_TO') return null
  const screen = screenOf(graph, action.destinationId, screens)
  return screen ? { kind: 'screen', id: screen } : null
}

const CLICKS = new Set(['ON_CLICK', 'ON_PRESS', 'MOUSE_UP', 'MOUSE_DOWN'])

/** Where a click on each layer of the screens goes: the first action of a click it can play. */
export function prototypeLinks(graph: SceneGraph, screens: readonly SceneNode[]): ClientLink[] {
  const ids = new Set(screens.map((screen) => screen.id))
  const links: ClientLink[] = []
  const visit = (node: SceneNode, screen: string) => {
    for (const reaction of node.reactions) {
      if (!CLICKS.has(reaction.trigger.type)) continue
      const target = reaction.actions
        .map((action) => targetOf(graph, action, ids))
        .find((found) => found !== null)
      if (target) {
        links.push({ screen, node: node.id, target })
        break
      }
    }
    for (const child of graph.getChildren(node.id)) if (child.visible) visit(child, screen)
  }
  for (const screen of screens) visit(screen, screen.id)
  return links
}

const FONT_FACE = /@font-face\s*\{[^}]*\}/g

/** The page's `@font-face` rules taken out, to be sent once for every screen. */
export function splitFontFaces(html: string): { html: string; fonts: string[] } {
  const fonts = html.match(FONT_FACE) ?? []
  return { html: fonts.length > 0 ? html.replace(FONT_FACE, '') : html, fonts }
}

export interface BuildOptions {
  graph: SceneGraph
  pageId: string
  name: string
  /** Where a presentation of the page starts: the selected screen, its first flow, or its first. */
  start: string | null
  /** One screen as a standalone HTML page with its layers marked. */
  render: (graph: SceneGraph, screenId: string) => Promise<string>
}

/** The page's prototype for a client link; null for a page with no screen. */
export async function buildClientPrototype({
  graph,
  pageId,
  name,
  start,
  render
}: BuildOptions): Promise<ClientPrototype | null> {
  const nodes = prototypeScreens(graph, pageId)
  if (nodes.length === 0) return null
  const fonts: string[] = []
  const screens: ClientScreen[] = []
  for (const node of nodes) {
    const page = splitFontFaces(await render(graph, node.id))
    fonts.push(...page.fonts)
    screens.push({
      id: node.id,
      name: node.name.trim() || node.id,
      width: Math.max(1, Math.round(node.width)),
      height: Math.max(1, Math.round(node.height)),
      html: page.html
    })
  }
  const first = start && screens.some((screen) => screen.id === start) ? start : nodes[0].id
  return {
    version: 1,
    name,
    pageId,
    start: first,
    screens,
    links: prototypeLinks(graph, nodes),
    fonts: uniq(fonts).join('\n'),
    tuning: sharedTuning(graph)
  }
}

/** One screen as a standalone page, its images and the fonts it uses inline, its layers marked. */
export async function renderPrototypeScreen(graph: SceneGraph, screenId: string): Promise<string> {
  const { html } = await renderNodesToHTML(graph, [screenId], {
    html: 'standalone',
    assets: 'inline',
    fonts: 'used',
    sourceIds: true
  })
  return html
}
