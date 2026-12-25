import type { ExportHTMLFile } from '../bundle'
import type { SiteProject } from './types'

export const textFile = (path: string, content: string): ExportHTMLFile => ({
  path,
  content: `${content.trim()}\n`
})

export const jsonFile = (path: string, value: unknown): ExportHTMLFile =>
  textFile(path, JSON.stringify(value, null, 2))

/** The stylesheets of a site and its fonts, in `src/styles`, and its images, in `public`. */
export const resourceFiles = (site: SiteProject): ExportHTMLFile[] => [
  textFile('src/styles/global.css', site.css),
  ...site.pages
    .filter(({ css }) => css)
    .map(({ slug, css }) => textFile(`src/styles/${slug}.css`, css)),
  ...(site.fontCSS ? [textFile('src/styles/fonts.css', site.fontCSS)] : []),
  ...site.fonts.map(({ path, content }) => ({ path: `src/styles/${path}`, content })),
  ...site.assets.map(({ path, content }) => ({ path: `public/${path}`, content }))
]
