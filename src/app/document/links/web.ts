import { omit } from 'es-toolkit'

import { notificationMessages } from '@/app/i18n/notifications'
import { openBrowserFileFromURL } from '@/app/shell/menu/files'

import { quoted, quotedError, showLinkedLayer, type LinkActions } from './layer'

/**
 * `https://kalka.design/?file=<https address>&node=<layer name>`: what `kalka://` is on the
 * desktop. A browser has no files to look in, so the link gives a whole address, fetched as it is.
 */
export interface WebLink {
  file: URL
  node?: string
}

const LINK_PARAMS = ['file', 'node'] as const

/** A name given twice means its last value, as in a `kalka://` link. */
function lastValue(params: URLSearchParams, name: (typeof LINK_PARAMS)[number]): string | null {
  return params.getAll(name).at(-1) || null
}

/**
 * The link in an address's query, or null when it names no file Kalka opens this way: only
 * `https:`, and only a `.pen` or `.fig`. One that is refused leaves a word in the console.
 */
export function readWebLink(search: string): WebLink | null {
  const params = new URLSearchParams(search)
  const address = lastValue(params, 'file')
  if (address === null) return null
  const file = URL.canParse(address) ? new URL(address) : null
  if (file?.protocol !== 'https:' || !/\.(?:pen|fig)$/i.test(file.pathname)) {
    console.warn('[Web link] Not the https address of a .pen or .fig file:', quoted(address))
    return null
  }
  // The server never sees the fragment: two links that differ only there are one document, and
  // tabs tell documents apart by their whole address.
  file.hash = ''
  return { file, node: lastValue(params, 'node') ?? undefined }
}

/**
 * Fetches a link's file. It comes from anyone, so no cookie goes with the request, and a
 * redirect, which could lead to an address without `https:`, is refused.
 */
function fetchAndOpen(file: URL): Promise<void> {
  return openBrowserFileFromURL(file, { credentials: 'omit', redirect: 'error' })
}

export async function openWebLink(
  { file, node }: WebLink,
  actions: LinkActions,
  open: (file: URL) => Promise<void> = fetchAndOpen
): Promise<void> {
  try {
    await open(file)
  } catch (error) {
    const failure = { name: quoted(file.host), error: quotedError(error) }
    actions.notify(notificationMessages.get().openFileFailed(failure), 'error')
    return
  }
  await showLinkedLayer(node, file.host, actions)
}

/** A query without what a link adds to it. */
export function withoutWebLinkParams<T>(query: Record<string, T>): Record<string, T> {
  return omit(query, [...LINK_PARAMS])
}

/**
 * Follows the link in the address bar, if any. `strip` takes it out of the address first, even
 * one that is refused, so neither a reload nor a copied address opens it again.
 */
export async function followWebLink(
  search: string,
  strip: () => void,
  actions: LinkActions,
  open?: (file: URL) => Promise<void>
): Promise<void> {
  const params = new URLSearchParams(search)
  if (!LINK_PARAMS.some((name) => params.has(name))) return
  const link = readWebLink(search)
  strip()
  if (link) await openWebLink(link, actions, open)
}
