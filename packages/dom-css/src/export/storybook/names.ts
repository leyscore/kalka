import { compact } from 'es-toolkit/array'

export { claimName, identifierName } from '#dom-css/names'

/** What a story's id has a dash for, however many come in a row. */
const NOT_IN_ID = /[- ’–—―′¿'`~!@#$%^&*()_|+=?;:",.<>{}[\]\\/]+/

/**
 * The id Storybook makes of a title, which it only has a function for in `storybook/internal/csf`,
 * out of reach of a browser. A test holds this against that function.
 */
export const storyId = (title: string): string =>
  compact(title.toLowerCase().split(NOT_IN_ID)).join('-')

/**
 * Tags a story file carries, which Storybook's sidebar filter and `main.ts` `tags` options
 * select by: every exported file, and the page it comes from.
 */
export const fileTags = (page: string) => ['kalka', `page:${storyId(page)}`]

/**
 * The tag every story but a file's first carries: each other variant or state. Excluding it
 * in Storybook leaves one story per component, the one the design shows at rest.
 */
export const VARIANT_TAG = 'variant'
