import {
  pageScreens,
  prototypeFlowMap,
  startScreen,
  suggestScreenLinks,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import type { ExportTarget } from '#core/io/types'

/** Smaller than this, a frame beside the screens is a part or a note, not a page. */
const SMALLEST_SCREEN = { width: 320, height: 240 }

/** A screen with the place it gets on the site. */
export interface SiteScreen {
  layer: SceneNode
  name: string
  slug: string
  route: string
}

/** How the pages of a site are found, where that is for its framework to say. */
export interface SiteAddresses {
  /** Whether names have letters from a to z only. */
  isLatin?: boolean
  route: (slug: string) => string
}

const AT_ITS_NAME: SiteAddresses = { route: (slug) => `/${slug}` }

/** Words that say what kind of frame a screen is, and nothing of the page it draws. */
const KIND_OF_FRAME = /\b(?:page|screen|desktop|ecran|web)\b/g

/** Lowercase words, without the accents of Latin letters, which other alphabets need. */
const wordsOf = (name: string) =>
  name
    .normalize('NFKD')
    .replaceAll(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .normalize('NFC')
    .toLowerCase()
    .replaceAll(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim()

/** What a screen is called: its name, or its canvas page's when it only says it is a screen. */
function screenName(graph: SceneGraph, { name, parentId }: SceneNode, isOnly: boolean): string {
  const page = parentId ? graph.getNode(parentId) : undefined
  const saysMore = wordsOf(name).replaceAll(KIND_OF_FRAME, '').trim() !== ''
  return (saysMore || isOnly || page?.type !== 'CANVAS' ? name : page.name).trim()
}

function slugOf(name: string): string {
  const words = wordsOf(name)
  const own = words.replaceAll(KIND_OF_FRAME, ' ').trim() || words
  return own.split(/ +/).join('-') || 'page'
}

/** What is left of a slug in plain letters: `page` for one in another alphabet. */
const latinSlug = (slug: string) =>
  slug
    .replaceAll(/[^a-z0-9-]/g, '')
    .replaceAll(/-{2,}/g, '-')
    .replaceAll(/^-|-$/g, '') || 'page'

function freeSlug(base: string, taken: Set<string>): string {
  let slug = base
  for (let copy = 2; taken.has(slug); copy++) slug = `${base}-${copy}`
  taken.add(slug)
  return slug
}

/** The layers that a target means as pages: those named, or the screens of its canvas pages. */
function screenLayers(graph: SceneGraph, target: ExportTarget): SceneNode[] {
  if (target.scope === 'node' || target.scope === 'selection') {
    const ids = target.scope === 'node' ? [target.nodeId] : target.nodeIds
    return ids.flatMap((id) => graph.getNode(id) ?? [])
  }
  const pageIds = target.scope === 'page' ? [target.pageId] : graph.getPages().map(({ id }) => id)
  const frames = pageIds
    .flatMap((id) => pageScreens(graph, id))
    .filter(({ type }) => type === 'FRAME')
  const screens = frames.filter(
    ({ width, height }) => width >= SMALLEST_SCREEN.width && height >= SMALLEST_SCREEN.height
  )
  return screens.length > 0 ? screens : frames
}

/** The screens to make a site of, each with its address. The one a prototype starts at is `/`. */
export function siteScreens(
  graph: SceneGraph,
  target: ExportTarget,
  { isLatin, route }: SiteAddresses = AT_ITS_NAME
): SiteScreen[] {
  const layers = screenLayers(graph, target)
  const starts = new Set(
    layers.flatMap(({ parentId }) => (parentId ? (startScreen(graph, parentId)?.id ?? []) : []))
  )
  const home = layers.find(({ id }) => starts.has(id)) ?? layers.at(0)
  const taken = new Set(['index'])
  return layers.map((layer) => {
    const isHome = layer === home
    const name = screenName(graph, layer, layers.length === 1)
    const called = isLatin ? latinSlug(slugOf(name)) : slugOf(name)
    const slug = isHome ? 'index' : freeSlug(called, taken)
    return { layer, name, slug, route: isHome ? '/' : route(slug) }
  })
}

/**
 * Where a click on each layer leads: what the prototype says, and for buttons and links it says
 * nothing about, the screen that their words name.
 */
export function siteLinks(
  graph: SceneGraph,
  screens: readonly SiteScreen[]
): ReadonlyMap<string, string> {
  const routes = new Map(screens.map(({ layer, route }) => [layer.id, route]))
  const links = new Map<string, string>()
  const add = (layer: string, screen: string) => {
    const route = routes.get(screen)
    if (route !== undefined && !links.has(layer)) links.set(layer, route)
  }
  for (const pageId of new Set(screens.flatMap(({ layer }) => layer.parentId ?? []))) {
    for (const { sourceId, to, overlay } of prototypeFlowMap(graph, pageId).links)
      if (!overlay) add(sourceId, to)
    for (const { sourceId, destinationId } of suggestScreenLinks(graph, pageId))
      add(sourceId, destinationId)
  }
  for (const { layer } of screens)
    for (const { node } of graph.flattenTree(layer.id))
      for (const { trigger, actions } of node.reactions) {
        const address = actions.find((action) => action.type === 'URL')
        if (trigger.type === 'ON_CLICK' && address?.type === 'URL' && address.url)
          links.set(node.id, address.url)
      }
  return links
}
