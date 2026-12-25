import type { SiteProject } from '../types'
import { labelOf } from './names'

const KALKA = 'https://kalka.design'

/** How long Shopify lets the name of a theme be. */
const LONGEST_NAME = 25

export const themeInfo = ({ name }: SiteProject) => ({
  name: 'theme_info',
  theme_name: labelOf(name).slice(0, LONGEST_NAME),
  theme_version: '1.0.0',
  theme_author: 'Kalka',
  theme_documentation_url: KALKA,
  theme_support_url: KALKA
})

/** What to do with the theme, first of all the pages that only a merchant can make. */
export function themeReadme({ name, pages }: SiteProject): string {
  const others = pages.filter(({ slug }) => slug !== 'index')
  const rows = others.map((page) => {
    const title = page.name.replaceAll('|', '\\|')
    return `| ${title} | \`${page.slug}\` | \`${page.slug}\` |`
  })
  const making = [
    '## Pages to create',
    'A theme cannot hold pages, only what they look like. In the Shopify admin, under Online Store > Pages, create one for each line. The handle is under "Search engine listing", and the template on the right.',
    ['| Title | Handle | Template |', '| --- | --- | --- |', ...rows].join('\n')
  ]
  const parts = [
    `# ${labelOf(name)}`,
    `Designed in [Kalka](${KALKA}) and exported as a Shopify theme.`,
    '## Install',
    "Upload the zip under Online Store > Themes > Add theme, or run Shopify's command line in this folder:",
    '```sh\nshopify theme dev    # look at it\nshopify theme push   # put it in your store\n```',
    ...(others.length > 0 ? making : []),
    '## What to change where',
    [
      '- Words, links, pictures and repeated cards: in the theme editor.',
      '- The header, the footer and what else every page has: `layout/theme.liquid`.',
      '- The sections of the pages: `sections/`, and what they are made of: `snippets/`.',
      '- Products, collections, the cart, the blog and search have plain templates to start from, styled in `assets/store.css`.'
    ].join('\n')
  ]
  return `${parts.join('\n\n')}\n`
}
