import { uniq } from 'es-toolkit/array'

import {
  CONTROLS_CSS,
  controlsScript,
  drawnPages,
  layersByElement,
  SOURCE_ID_ATTR,
  type DesignDocument,
  type DesignElement,
  type DesignNode,
  type DesignStyleDeclaration,
  type SitePageSource
} from '@kalka/dom-css/export'
import {
  WRITTEN_ELEMENT_ATTR,
  WRITTEN_PAGE_CSS,
  writtenSource,
  type SceneGraph
} from '@kalka/scene-graph'

import { nothingToExport } from '#core/io/define'
import { responsiveDocument } from '#core/io/formats/html'
import type { ExportTarget } from '#core/io/types'
import { resolveHTMLImageReferences } from '#core/tools/html/images'

import { LiveSite } from './live'
import { overlaysOf, siteOverlays } from './overlays'
import { siteLinks, siteScreens, type SiteAddresses, type SiteScreen } from './screens'

const MARKED = new RegExp(` ${WRITTEN_ELEMENT_ATTR}="(\\d+)"`, 'g')

/** The code a screen was written as, each element marked with its layer; none for a drawn one. */
function writtenPage(graph: SceneGraph, { layer }: SiteScreen): string | undefined {
  if (!layer.written) return undefined
  const source = writtenSource(layer.written)
  const root = source?.outline().at(0)
  if (!source || !root) return resolveHTMLImageReferences(graph, layer.written.html)
  const layers = layersByElement(graph, layer)
  const marked = source.marked(root.id, WRITTEN_ELEMENT_ATTR).replace(MARKED, (_, own) => {
    const id = layers.get(own)
    return id === undefined ? '' : ` ${SOURCE_ID_ATTR}="${id}"`
  })
  return resolveHTMLImageReferences(graph, marked)
}

/** Makes links of the layers of a drawn screen that lead to another. */
function withLinks(node: DesignNode, links: ReadonlyMap<string, string>): DesignNode {
  if (node.type === 'text') return node
  const href = links.get(node.sourceSceneNodeId ?? '')
  const isBox = node.tagName === 'div' || node.tagName === 'span'
  if (href === undefined || !isBox || holdsLink(node))
    return { ...node, children: node.children.map((child) => withLinks(child, links)) }
  // A link is in a line of text unless it says otherwise.
  const own: DesignStyleDeclaration = node.tagName === 'div' ? { display: 'block' } : {}
  return {
    ...node,
    tagName: 'a',
    attrs: { ...node.attrs, href },
    inlineStyle: { ...own, ...node.inlineStyle }
  }
}

const holdsLink = ({ children }: DesignElement): boolean =>
  children.some(
    (child) =>
      child.type === 'element' &&
      (child.tagName === 'a' || child.tagName === 'button' || holdsLink(child))
  )

/** The pages of a site as HTML, before they share anything. */
export interface SitePages {
  pages: SitePageSource[]
  /** What runs the controls and the overlays of the pages; empty when nothing needs it. */
  script: string
  /** Where the layers that lead to a page go, by the layer's id. */
  links: ReadonlyMap<string, string>
  /** The screens and the overlays that the pages are of, and all that is drawn of them. */
  layers: string[]
  drawn: DesignDocument
  screens: SiteScreen[]
}

/** Each screen of a document as a page whose links, controls and overlays work. */
export async function sitePages(
  graph: SceneGraph,
  target: ExportTarget,
  addresses?: SiteAddresses
): Promise<SitePages> {
  const screens = siteScreens(graph, target, addresses)
  if (screens.length === 0) throw nothingToExport()
  const links = siteLinks(graph, screens)
  const overlays = siteOverlays(graph)
  const codes = screens.map((screen) => writtenPage(graph, screen))
  // A page kept as its code opens what it opens by itself.
  const opened = screens.map(({ layer }, at) =>
    codes[at] === undefined ? overlaysOf(overlays, layer.id) : []
  )
  const overlayIds = uniq(opened.flat())
  const layers = [...screens.map(({ layer }) => layer.id), ...overlayIds]
  const design = responsiveDocument(graph, layers, { includeSourceIds: true })
  const live = new LiveSite(graph, design.tokens, links, overlays)
  const roots = design.children.flatMap((root, at) => {
    if (at >= screens.length) return withLinks(live.overlay(layers[at], root), links)
    return codes[at] === undefined ? withLinks(live.screen(layers[at], root), links) : []
  })
  const { bodies, css } = await drawnPages({ ...design, children: roots })
  const script = controlsScript(bodies.join(''))
  const base = css + (script ? CONTROLS_CSS : '')
  const firstOverlay = bodies.length - overlayIds.length
  const overlayBodies = new Map(overlayIds.map((id, at) => [id, bodies[firstOverlay + at]]))
  const screenBodies = bodies.slice(0, firstOverlay).values()
  const pages = screens.map(({ name, slug, route }, at): SitePageSource => {
    const page = { name, slug, route }
    const code = codes[at]
    if (code !== undefined) return { ...page, base: WRITTEN_PAGE_CSS, html: code }
    const { value: screen } = screenBodies.next()
    const body = [screen, ...opened[at].map((id) => overlayBodies.get(id))].join('\n')
    return { ...page, base, html: `<!doctype html><body>${body}</body>` }
  })
  // The text of a page kept as its code needs its fonts too.
  const written = design.children.filter((_, at) => codes[at] !== undefined)
  return {
    pages,
    script,
    links,
    layers,
    screens,
    drawn: { ...design, children: [...roots, ...written] }
  }
}
