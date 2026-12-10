import { compact } from 'es-toolkit/array'

import { inlinePageImages, srcsetEntries } from '@/app/document/io/web/images'

// A web page opened from its link, such as https://example.com/: its HTML, with the stylesheets
// it links folded in and every address made absolute, as one `.html` file the DOM import reads.
// The page's scripts do not run: what imports is the markup the server sends, so a page that
// draws itself with JavaScript comes in as far as its server-rendered HTML goes.

/** How many linked stylesheets a page may bring in, and how large each may be. */
const MAX_STYLESHEETS = 24
const MAX_STYLESHEET_BYTES = 8 * 1024 * 1024

/** Attributes that hold one address, resolved against the page. */
const URL_ATTRIBUTES = ['src', 'href', 'poster', 'action', 'data'] as const
/** Attributes that hold a list of candidates, `url 2x, url 640w`. */
const SRCSET_ATTRIBUTES = ['srcset', 'imagesrcset'] as const

type Fetcher = (input: URL, init?: RequestInit) => Promise<Response>

/** Whether a reply is a web page rather than a design file: by its type, or a link with no file. */
export function isWebPageResponse(url: URL, contentType: string | null, fileName: string): boolean {
  if (contentType && /^\s*(text\/html|application\/xhtml\+xml)\b/i.test(contentType)) return true
  // A path such as `/` or `/pricing` names no file; a server that omits the type still sent a page.
  return !contentType && !/\.[a-z0-9]+$/i.test(fileName) && url.protocol.startsWith('http')
}

/** The file name a page imports under: its host, and its path when it has one. */
export function webPageFileName(url: URL): string {
  const path = compact(url.pathname.split('/')).map((segment) =>
    decodeURIComponent(segment).replace(/\.(html?|xhtml|php|aspx?)$/i, '')
  )
  const name = [url.hostname.replace(/^www\./, ''), ...path]
    .join(' ')
    .replace(/[\\/:*?"<>|]+/g, '-')
    .trim()
  return `${name || 'Web page'}.html`
}

function parseURL(address: string): URL | null {
  try {
    return new URL(address)
  } catch {
    return null
  }
}

function absolute(address: string, base: URL): string {
  const trimmed = address.trim()
  if (
    !trimmed ||
    /^(data|blob|about|javascript|mailto|tel):/i.test(trimmed) ||
    trimmed.startsWith('#')
  )
    return address
  try {
    return new URL(trimmed, base).href
  } catch {
    return address
  }
}

/** A stylesheet whose `url()`s and `@import`s point where they did from `base`. */
export function absoluteCSS(css: string, base: URL): string {
  return css
    .replace(
      /url\(\s*(['"]?)([^'")]*)\1\s*\)/gi,
      (_match, quote: string, address: string) =>
        `url(${quote || '"'}${absolute(address, base)}${quote || '"'})`
    )
    .replace(
      /@import\s+(['"])([^'"]+)\1/gi,
      (_match, quote: string, address: string) =>
        `@import ${quote}${absolute(address, base)}${quote}`
    )
}

/** A `srcset` with each candidate's address made absolute. */
export function absoluteSrcset(srcset: string, base: URL): string {
  return srcsetEntries(srcset)
    .map(([address = '', ...descriptors]) => [absolute(address, base), ...descriptors].join(' '))
    .join(', ')
}

async function readStylesheet(
  href: URL,
  fetcher: Fetcher,
  signal?: AbortSignal
): Promise<string | null> {
  try {
    const response = await fetcher(href, { credentials: 'omit', signal })
    if (!response.ok) return null
    const declared = Number(response.headers.get('content-length'))
    if (Number.isFinite(declared) && declared > MAX_STYLESHEET_BYTES) return null
    const css = await response.text()
    return css.length > MAX_STYLESHEET_BYTES
      ? null
      : absoluteCSS(css, new URL(response.url || href.href))
  } catch {
    // A stylesheet that cannot be read leaves the page less styled, never unopened.
    return null
  }
}

/**
 * The page as a document of its own: scripts and the `<base>` gone, every address absolute, each
 * linked stylesheet in a `<style>` where its `<link>` was, so the import keeps its rules, and each
 * picture it shows written in, so the import keeps it too.
 */
export async function inlineWebPage(
  html: string,
  pageURL: URL,
  fetcher: Fetcher,
  signal?: AbortSignal
): Promise<string> {
  const page = new DOMParser().parseFromString(html, 'text/html')
  const declaredBase = page.querySelector('base[href]')?.getAttribute('href')
  const base = declaredBase ? new URL(absolute(declaredBase, pageURL)) : pageURL

  for (const element of page.querySelectorAll('script, noscript, base, meta[http-equiv]')) {
    element.remove()
  }
  for (const element of page.querySelectorAll('[loading]')) element.removeAttribute('loading')
  for (const attribute of URL_ATTRIBUTES) {
    for (const element of page.querySelectorAll(`[${attribute}]`)) {
      element.setAttribute(attribute, absolute(element.getAttribute(attribute) ?? '', base))
    }
  }
  for (const attribute of SRCSET_ATTRIBUTES) {
    for (const element of page.querySelectorAll(`[${attribute}]`)) {
      element.setAttribute(attribute, absoluteSrcset(element.getAttribute(attribute) ?? '', base))
    }
  }
  for (const element of page.querySelectorAll('[style]')) {
    element.setAttribute('style', absoluteCSS(element.getAttribute('style') ?? '', base))
  }
  for (const style of page.querySelectorAll('style')) {
    // A `<style>` holds raw text, which `innerHTML` returns unescaped; `textContent` is typed
    // nullable in the DOM types vue-tsc reads and non-null in the linter's.
    style.textContent = absoluteCSS(style.innerHTML, base)
  }

  const links = [...page.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet" i][href]')]
  const sheets = await Promise.all(
    links.slice(0, MAX_STYLESHEETS).map((link) => {
      // Already absolute: an address that is still not a URL names no stylesheet to read.
      const href = parseURL(link.getAttribute('href') ?? '')
      return href ? readStylesheet(href, fetcher, signal) : null
    })
  )
  signal?.throwIfAborted()
  await inlinePageImages(page, base, fetcher, signal)
  links.forEach((link, index) => {
    // Past the cap a link has no entry and stays a link.
    const css = sheets.at(index)
    if (css === null || css === undefined) return
    const style = page.createElement('style')
    const media = link.getAttribute('media')
    if (media) style.setAttribute('media', media)
    style.textContent = css
    link.replaceWith(style)
  })

  return `<!doctype html>\n${page.documentElement.outerHTML}`
}

/** The web app's page reader, on its own origin (`vite/page-reader.ts`). */
const PAGE_READER_PATH = '/api/page'

/** A page reader's refusal, by its reason. */
export class PageReaderError extends Error {
  constructor(readonly reason: string) {
    super(`The page reader did not read the link: ${reason}`)
    this.name = 'PageReaderError'
  }
}

/**
 * Reads a link through the web app's page reader, for a site that does not let other sites read
 * it; the reply stands in for the site's own, with its type, status and final address. Null where
 * the app is served without a reader, such as a static copy of it.
 */
export async function readThroughPageReader(
  input: URL,
  init: RequestInit | undefined,
  origin: string
): Promise<Response | null> {
  const reader = new URL(PAGE_READER_PATH, origin)
  reader.searchParams.set('url', input.href)
  const response = await fetch(reader, { signal: init?.signal, credentials: 'omit' })
  const type = response.headers.get('X-Page-Content-Type')
  const reason = response.headers.get('X-Page-Error')
  if (reason) throw new PageReaderError(reason)
  if (type === null) return null
  const answer = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: { 'Content-Type': type }
  })
  return Object.defineProperty(answer, 'url', {
    value: response.headers.get('X-Page-URL') ?? input.href
  })
}
