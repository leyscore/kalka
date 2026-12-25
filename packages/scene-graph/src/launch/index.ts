import { isEqual } from 'es-toolkit/predicate'

import type { SceneGraph } from '../index'
import { readPluginData, withPluginData } from '../plugin-data/field'
import { KALKA_PLUGIN_DATA } from '../plugin-data/fields'
import type { SceneNode } from '../types'
import { MAX_DETAIL, type PageDetails, type SiteDetails } from './schema'

export { MAX_DETAIL, type PageDetails, type SiteDetails } from './schema'

/** What a change to a layer's stored details writes on it. */
type StoredChange = Pick<SceneNode, 'pluginData'>

/**
 * What an image shows, in words, for people who can't see it. Empty for one that only decorates,
 * which screen readers then pass over; undefined while nobody has said.
 */
export const imageDescription = ({ pluginData }: SceneNode): string | undefined =>
  readPluginData(pluginData, KALKA_PLUGIN_DATA.imageDescription)

/** Text as one line, no longer than what is kept. */
const oneLine = (text: string) => text.replaceAll(/\s+/g, ' ').trim().slice(0, MAX_DETAIL).trim()

export function imageDescriptionChange(
  { pluginData }: SceneNode,
  description: string | undefined
): StoredChange {
  const stored = description === undefined ? undefined : oneLine(description)
  return { pluginData: withPluginData(pluginData, KALKA_PLUGIN_DATA.imageDescription, stored) }
}

/** The fields that say something, or undefined when none does. */
function written<T extends PageDetails | SiteDetails>(details: T): T | undefined {
  const entries = Object.entries(details).flatMap(([name, value]) => {
    const text = typeof value === 'string' ? oneLine(value) : ''
    return text ? [[name, text]] : []
  })
  return entries.length > 0 ? (Object.fromEntries(entries) as T) : undefined
}

/** What a screen says of the page it draws, for search results and shared links. */
export const pageDetails = ({ pluginData }: SceneNode): PageDetails =>
  readPluginData(pluginData, KALKA_PLUGIN_DATA.pageDetails) ?? {}

/** Changes some of a screen's details. An empty one is taken away. */
export function pageDetailsChange(screen: SceneNode, changes: PageDetails): StoredChange {
  const stored = written({ ...pageDetails(screen), ...changes })
  return { pluginData: withPluginData(screen.pluginData, KALKA_PLUGIN_DATA.pageDetails, stored) }
}

/** What the document says of the site it draws. */
export function siteDetails(graph: SceneGraph): SiteDetails {
  const root = graph.getNode(graph.rootId)
  return readPluginData(root?.pluginData, KALKA_PLUGIN_DATA.siteDetails) ?? {}
}

/** Changes some of the site's details, to write on the document's root. */
export function siteDetailsChange(graph: SceneGraph, changes: SiteDetails): StoredChange {
  const entries = graph.getNode(graph.rootId)?.pluginData ?? []
  const stored = written({ ...siteDetails(graph), ...changes })
  return { pluginData: withPluginData(entries, KALKA_PLUGIN_DATA.siteDetails, stored) }
}

/**
 * What a page is called where its screen gives no title: the site's name on the home page, and
 * after the screen's on the others.
 */
export function defaultPageTitle(
  screenName: string,
  isHome: boolean,
  { name }: SiteDetails
): string {
  if (!name || name === screenName) return screenName
  return isHome ? name : `${screenName} | ${name}`
}

/** Whether two sets of details say the same. */
export const saysTheSame = (a: PageDetails | SiteDetails, b: PageDetails | SiteDetails) =>
  isEqual(written(a), written(b))

/**
 * The address of a site as its pages can name it, without a slash at its end: `https` unless it
 * says otherwise. Undefined for what is no address of a site.
 */
export function siteOrigin(address: string | undefined): string | undefined {
  const text = address?.trim()
  if (!text) return undefined
  const url = URL.parse(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`)
  if (!url || !/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) return undefined
  return url.origin + url.pathname.replace(/\/+$/, '')
}
