import { kebabCase } from 'es-toolkit/string'
import { zipSync, type Zippable } from 'fflate'

import {
  astroProject,
  drawnPages,
  layersByElement,
  reactProject,
  shopifyTheme,
  siteProject,
  SOURCE_ID_ATTR,
  type DesignDocument,
  type DesignElement,
  type DesignNode,
  type DesignStyleDeclaration,
  type SitePageSource,
  type SiteProject
} from '@kalka/dom-css/export'
import {
  normalizeLabel,
  WRITTEN_ELEMENT_ATTR,
  WRITTEN_PAGE_CSS,
  writtenSource,
  type SceneGraph
} from '@kalka/scene-graph'

import { nothingToExport } from '#core/io/define'
import { layerFonts, responsiveDocument } from '#core/io/formats/html'
import type { ExportAsset, ExportTarget } from '#core/io/types'
import { resolveHTMLImageReferences } from '#core/tools/html/images'

import { siteLinks, siteScreens, type SiteAddresses, type SiteScreen } from './screens'

/** The frameworks that a document can be exported to as a project. */
export const SITE_FRAMEWORKS = ['astro', 'react', 'shopify'] as const
export type SiteFramework = (typeof SITE_FRAMEWORKS)[number]

interface SiteWriter {
  write: (site: SiteProject) => ExportAsset[]
  /** Where it has the pages, when it is not at their names. */
  addresses?: SiteAddresses
}

const WRITERS: Record<SiteFramework, SiteWriter> = {
  astro: { write: astroProject },
  react: { write: reactProject },
  // Templates are named in plain letters, and a store has all of its pages in one place.
  shopify: {
    write: shopifyTheme,
    addresses: { isLatin: true, route: (slug) => `/pages/${slug}` }
  }
}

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

/** A name as npm takes one: `Été 2026` is `ete-2026`. */
const packageName = (name: string) =>
  kebabCase(normalizeLabel(name)).replaceAll(/[^a-z0-9-]/g, '') || 'site'

export interface SiteExportOptions {
  /** What the project is called, such as its document; `site` unless set. */
  name?: string
  /** Whether the project has the font files of its text, as it does unless this is false. */
  fonts?: boolean
}

/** The screens of a document as a site, for a framework to write. */
async function readSite(
  graph: SceneGraph,
  target: ExportTarget,
  { name = '', fonts = true }: SiteExportOptions,
  addresses?: SiteAddresses
): Promise<SiteProject> {
  const screens = siteScreens(graph, target, addresses)
  if (screens.length === 0) throw nothingToExport()
  const links = siteLinks(graph, screens)
  const ids = screens.map(({ layer }) => layer.id)
  const drawn: DesignDocument = responsiveDocument(graph, ids, { includeSourceIds: true })
  const codes = screens.map((screen) => writtenPage(graph, screen))
  const isDrawn = (at: number) => codes[at] === undefined
  const roots = drawn.children.filter((_, at) => isDrawn(at)).map((root) => withLinks(root, links))
  const { bodies, css } = await drawnPages({ ...drawn, children: roots })
  const pages = screens.map(({ name: title, slug, route }, at): SitePageSource => {
    const page = { name: title, slug, route }
    const code = codes[at]
    if (code !== undefined) return { ...page, base: WRITTEN_PAGE_CSS, html: code }
    return { ...page, base: css, html: `<!doctype html><body>${bodies.shift() ?? ''}</body>` }
  })
  return siteProject({
    name: packageName(name),
    graph,
    pages,
    fonts: fonts ? await layerFonts(graph, ids, drawn, 'fonts') : [],
    links
  })
}

/** A document as a project of a framework: every file of it, by its path in the project. */
export async function exportSite(
  graph: SceneGraph,
  target: ExportTarget,
  framework: SiteFramework,
  options: SiteExportOptions = {}
): Promise<ExportAsset[]> {
  const { write, addresses } = WRITERS[framework]
  return write(await readSite(graph, target, options, addresses))
}

/** A fixed date for every entry, so that the same site gives the same bytes. */
const ENTRY_DATE = new Date(Date.UTC(2026, 0, 1))

/** The files of a project as one archive. */
export function zipSite(files: readonly ExportAsset[]): Uint8Array {
  const entries: Zippable = {}
  for (const { path, content } of files) {
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
    entries[path] = [bytes, { mtime: ENTRY_DATE }]
  }
  return zipSync(entries)
}
