import { kebabCase } from 'es-toolkit/string'
import { zipSync, type Zippable } from 'fflate'

import {
  astroProject,
  reactProject,
  shopifyTheme,
  siteProject,
  wordpressTheme,
  type SiteProject
} from '@kalka/dom-css/export'
import { normalizeLabel, type SceneGraph } from '@kalka/scene-graph'

import { layerFonts } from '#core/io/formats/html'
import type { ExportAsset, ExportTarget } from '#core/io/types'

import { sitePages } from './pages'
import type { SiteAddresses } from './screens'

/** The frameworks that a document can be exported to as a project. */
export const SITE_FRAMEWORKS = ['astro', 'react', 'shopify', 'wordpress'] as const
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
  },
  wordpress: { write: wordpressTheme }
}

/** Whether an archive holds the project in a folder of its name, as WordPress installs a theme. */
const IN_FOLDER: ReadonlySet<SiteFramework> = new Set<SiteFramework>(['wordpress'])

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
  const { drawn, layers, ...site } = await sitePages(graph, target, addresses)
  return siteProject({
    ...site,
    name: packageName(name),
    graph,
    fonts: fonts ? await layerFonts(graph, layers, drawn, 'fonts') : []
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

/** A document as a project of a framework, in one archive. */
export async function exportSiteArchive(
  graph: SceneGraph,
  target: ExportTarget,
  framework: SiteFramework,
  options: SiteExportOptions = {}
): Promise<Uint8Array> {
  const files = await exportSite(graph, target, framework, options)
  const folder = IN_FOLDER.has(framework) ? `${packageName(options.name ?? '')}/` : ''
  const entries: Zippable = {}
  for (const { path, content } of files) {
    const bytes = typeof content === 'string' ? new TextEncoder().encode(content) : content
    entries[folder + path] = [bytes, { mtime: ENTRY_DATE }]
  }
  return zipSync(entries)
}
