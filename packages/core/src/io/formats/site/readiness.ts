import { countBy } from 'es-toolkit/array'

import { readPageAbout } from '@kalka/dom-css/export'
import {
  defaultPageTitle,
  pageDetails,
  siteDetails,
  siteOrigin,
  type PageDetails,
  type SceneGraph,
  type SiteDetails
} from '@kalka/scene-graph'

import type { ExportTarget } from '#core/io/types'

import { siteScreens } from './screens'

/** The most letters that search results show of a page before they cut its text. */
export const SHOWN_LETTERS = { title: 60, description: 160 } as const

/** What is left to do for a page to read well in search results and in shared links. */
export type LaunchGap = 'title-repeated' | 'title-long' | 'description-missing' | 'description-long'

/** A page of the site as people will find it. */
export interface LaunchPage {
  /** The screen that draws it. */
  id: string
  name: string
  route: string
  /** What the design says of it. */
  details: PageDetails
  /** What it is called where the design doesn't say. */
  defaultTitle: string
  /** What its own code says of it, where the design doesn't. */
  defaultDescription?: string
  /** What people read. */
  title: string
  description: string
  gaps: LaunchGap[]
}

export interface LaunchReadiness {
  site: SiteDetails
  /** Where the site is, once a usable address was given. */
  origin?: string
  pages: LaunchPage[]
}

type CodeAbout = ReturnType<typeof readPageAbout>
const readCodes = new WeakMap<object, CodeAbout>()

/** What the code of a page kept as it was written says of it, read once for each version of it. */
function codeAbout(written: { html: string } | null): CodeAbout {
  if (!written) return {}
  const known = readCodes.get(written)
  if (known) return known
  const about = readPageAbout(written.html)
  readCodes.set(written, about)
  return about
}

/** How a document's pages will show once they are online, and what is left to say of them. */
export function launchReadiness(
  graph: SceneGraph,
  target: ExportTarget = { scope: 'document' }
): LaunchReadiness {
  const site = siteDetails(graph)
  const pages = siteScreens(graph, target).map(({ layer, name, route }) => {
    const details = pageDetails(layer)
    const code = codeAbout(layer.written)
    const defaultTitle = code.title ?? defaultPageTitle(name, route === '/', site)
    return {
      id: layer.id,
      name,
      route,
      details,
      defaultTitle,
      defaultDescription: code.description,
      title: details.title ?? defaultTitle,
      description: details.description ?? code.description ?? ''
    }
  })
  const uses = countBy(pages, ({ title }) => title.toLowerCase())
  return {
    site,
    origin: siteOrigin(site.address),
    pages: pages.map((page) => {
      const { title, description } = page
      const gaps: LaunchGap[] = []
      if (uses[title.toLowerCase()] > 1) gaps.push('title-repeated')
      if (title.length > SHOWN_LETTERS.title) gaps.push('title-long')
      if (!description) gaps.push('description-missing')
      if (description.length > SHOWN_LETTERS.description) gaps.push('description-long')
      return { ...page, gaps }
    })
  }
}
