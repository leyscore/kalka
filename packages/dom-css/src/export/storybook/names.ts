export { claimName, identifierName } from '#dom-css/names'

/**
 * The id Storybook gives a story of this title. This has to match its own `sanitize`, which only
 * its internal entry point exports; a test compares the two.
 */
export function storyId(title: string): string {
  return title
    .toLowerCase()
    .replace(/[ ’–—―′¿'`~!@#$%^&*()_|+\-=?;:'",.<>{}[\]\\/]/gi, '-')
    .replace(/-+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '')
}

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
