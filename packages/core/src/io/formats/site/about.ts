import type { PageAbout, SiteAbout } from '@kalka/dom-css/export'
import {
  defaultPageTitle,
  pageDetails,
  siteDetails,
  siteOrigin,
  type SceneGraph
} from '@kalka/scene-graph'

import type { ExportAsset, IOContext } from '#core/io/types'

import { iconPicture, SHARE_SIZE, sharePicture } from './pictures'
import type { SiteScreen } from './screens'

/** What a site says of itself outside its pages, with the pictures that takes. */
export interface SiteIntroduction {
  site: SiteAbout
  /** One for each screen, in their order. */
  pages: PageAbout[]
  files: ExportAsset[]
}

/** The icon of the browser's tab, and the one of a phone's home screen, in pixels. */
const ICONS = [
  { path: 'favicon.png', size: 96 },
  { path: 'apple-touch-icon.png', size: 180 }
] as const

/**
 * What the document says of the site it draws and of each of its pages. `isHosted` is for a
 * platform that tells by itself where the site is and what it is called, once it is installed.
 */
export async function introduction(
  graph: SceneGraph,
  screens: readonly SiteScreen[],
  { isHosted = false }: { isHosted?: boolean },
  context: IOContext
): Promise<SiteIntroduction> {
  const details = siteDetails(graph)
  const files: ExportAsset[] = []
  const iconLayer = details.icon ? graph.getNode(details.icon) : undefined
  const icons: string[] = []
  for (const { path, size } of iconLayer ? ICONS : []) {
    const content = iconLayer && (await iconPicture(graph, iconLayer, size, context))
    if (!content) continue
    files.push({ path, content })
    icons.push(path)
  }

  const pages: PageAbout[] = []
  for (const { layer, name, slug, route } of screens) {
    const { title, description, shareImage } = pageDetails(layer)
    const about: PageAbout = {
      title,
      description,
      fallbackTitle: isHosted ? undefined : defaultPageTitle(name, route === '/', details)
    }
    // A page that nothing was prepared for is exported as it always was.
    const picture = shareImage ? graph.getNode(shareImage) : undefined
    if (picture || title || description) {
      const content = await sharePicture(graph, picture ?? layer, picture !== undefined, context)
      const path = `share/share-${slug}.png`
      if (content) {
        files.push({ path, content })
        about.image = { path, ...SHARE_SIZE }
      }
    }
    pages.push(about)
  }
  const [tab, touch] = icons
  const site: SiteAbout = {
    name: details.name,
    language: details.language,
    origin: isHosted ? undefined : siteOrigin(details.address),
    icon: tab && touch ? { tab, touch } : undefined
  }
  return { site, pages, files }
}
