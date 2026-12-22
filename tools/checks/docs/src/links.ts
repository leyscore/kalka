import path from 'node:path'

import type { Definition, Link } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { visit } from 'unist-util-visit'

import { isServed, type Site } from './pages.ts'

const OTHER_SITE = /^(?:[a-z][a-z\d+.-]*:|\/\/)/i

/** Downloads and pictures, which the site also serves from elsewhere than its pages. */
const ASSET = /^\.(?:avif|fig|gif|ico|jpe?g|json|pen|png|svg|txt|webp)$/

/** The addresses that a page links to; code that looks like a link is not one. */
function linksIn(markdown: string): string[] {
  const links: Array<Definition | Link> = []
  visit(fromMarkdown(markdown), ['definition', 'link'], (node) => {
    if (node.type === 'definition' || node.type === 'link') links.push(node)
  })
  return links.map(({ url }) => url)
}

export async function linkErrors(site: Site): Promise<string[]> {
  const errors = await Promise.all(
    site.pages.map(async (page) => {
      const markdown = await Bun.file(path.join(site.folder, page)).text()
      return linksIn(markdown)
        .map((link) => link.replace(/[?#].*$/s, '').trim())
        .filter((link) => link !== '' && !OTHER_SITE.test(link))
        .filter((link) => !ASSET.test(path.extname(link)) && !isServed(site, link, page))
        .map((link) => `${page} links to missing target '${link}'.`)
    })
  )
  return errors.flat()
}
