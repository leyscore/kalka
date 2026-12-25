import { kebabCase } from 'es-toolkit/string'
import { zipSync, type Zippable } from 'fflate'

import { astroProject, siteProject, type SiteProject } from '@kalka/dom-css/export'
import { normalizeLabel, type SceneGraph } from '@kalka/scene-graph'

import { layerFonts } from '#core/io/formats/html'
import type { ExportAsset, ExportTarget } from '#core/io/types'

import { sitePages } from './pages'

/** The frameworks that a document can be exported to as a project. */
export const SITE_FRAMEWORKS = ['astro'] as const
export type SiteFramework = (typeof SITE_FRAMEWORKS)[number]

const WRITERS: Record<SiteFramework, (site: SiteProject) => ExportAsset[]> = {
  astro: astroProject
}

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
  { name = '', fonts = true }: SiteExportOptions
): Promise<SiteProject> {
  const { drawn, layers, ...site } = await sitePages(graph, target)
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
  return WRITERS[framework](await readSite(graph, target, options))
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
