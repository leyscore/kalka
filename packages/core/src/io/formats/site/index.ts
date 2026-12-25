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
import type { ExportAsset, ExportTarget, IOContext } from '#core/io/types'

import { introduction } from './about'
import { sitePages } from './pages'
import type { SiteAddresses } from './screens'

export { iconPicture, SHARE_SIZE, sharePicture } from './pictures'
export {
  launchReadiness,
  SHOWN_LETTERS,
  type LaunchGap,
  type LaunchPage,
  type LaunchReadiness
} from './readiness'

/** The frameworks that a document can be exported to as a project. */
export const SITE_FRAMEWORKS = ['astro', 'react', 'shopify', 'wordpress'] as const
export type SiteFramework = (typeof SITE_FRAMEWORKS)[number]

interface SiteWriter {
  write: (site: SiteProject) => ExportAsset[]
  /** Where it has the pages, when it is not at their names. */
  addresses?: SiteAddresses
  /** Whether it is installed in a platform that says by itself where the site is. */
  isHosted?: boolean
}

const WRITERS: Record<SiteFramework, SiteWriter> = {
  astro: { write: astroProject },
  react: { write: reactProject },
  // Templates are named in plain letters, and a store has all of its pages in one place.
  shopify: {
    write: shopifyTheme,
    isHosted: true,
    addresses: { isLatin: true, route: (slug) => `/pages/${slug}` }
  },
  wordpress: { write: wordpressTheme, isHosted: true }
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
  /** What draws the pictures of the site's links and its icon; CanvasKit alone unless set. */
  context?: IOContext
}

/** The screens of a document as a site, for a framework to write. */
async function readSite(
  graph: SceneGraph,
  target: ExportTarget,
  { name = '', fonts = true, context = {} }: SiteExportOptions,
  writer: SiteWriter
): Promise<SiteProject> {
  const { drawn, layers, screens, pages, ...site } = await sitePages(
    graph,
    target,
    writer.addresses
  )
  const about = await introduction(graph, screens, writer, context)
  return siteProject({
    ...site,
    pages: pages.map((page, at) => ({ ...page, about: about.pages[at] })),
    about: about.site,
    files: about.files,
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
  const writer = WRITERS[framework]
  return writer.write(await readSite(graph, target, options, writer))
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
