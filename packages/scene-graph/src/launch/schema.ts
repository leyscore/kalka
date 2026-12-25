import * as v from 'valibot'

/** What a page of the site to be says of itself outside its own window. */
export interface PageDetails {
  /** What search results, shared links and the browser's tab call it; its screen's name unless set. */
  title?: string
  /** What search results and shared links say under that. */
  description?: string
  /** The layer whose picture goes with a shared link; the top of the screen unless set. */
  shareImage?: string
}

/** What all the pages of the site to be have in common. */
export interface SiteDetails {
  /** What the site is called, next to the title of a page. */
  name?: string
  /** Where it will be, such as `https://example.com`. */
  address?: string
  /** The language of its text, such as `fr`. */
  language?: string
  /** The layer drawn as the icon in the browser's tab. */
  icon?: string
}

/** The most a description or a title keeps, well past what any search result shows. */
export const MAX_DETAIL = 1000

const words = v.pipe(v.string(), v.maxLength(MAX_DETAIL))
const layerId = v.pipe(v.string(), v.nonEmpty(), v.maxLength(64))
/** A field that can't be read is left out, and the others still count. */
const field = (shape: v.GenericSchema<unknown, string>) => v.fallback(v.optional(shape), undefined)

export const imageDescriptionSchema: v.GenericSchema<unknown, string> = words

export const pageDetailsSchema: v.GenericSchema<unknown, PageDetails> = v.object({
  title: field(words),
  description: field(words),
  shareImage: field(layerId)
})

export const siteDetailsSchema: v.GenericSchema<unknown, SiteDetails> = v.object({
  name: field(words),
  address: field(words),
  language: field(words),
  icon: field(layerId)
})
