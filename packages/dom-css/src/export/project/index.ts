import { compact } from 'es-toolkit/array'

import type { SceneGraph } from '@kalka/scene-graph'

import { animationKeyframesCSS } from '../animations'
import type { ExportHTMLFile } from '../bundle'
import { imageFileCollector, replaceDataImages, replaceHTMLDataImages } from '../images'
import { fontFaceStylesheet, type WebFontFaceAsset } from '../page/fonts'
import { printedCSS } from '../page/stylesheet'
import { introduce, searchFiles, type PageAbout, type SiteAbout } from './about'
import { documentComponents } from './instances'
import { linkPages, Routes } from './links'
import { ComponentNames } from './names'
import { everyNode, plainValue, readPage, withoutLayers, type PageNodes } from './nodes'
import { repeatedComponents, sectionComponents } from './repeats'
import { shareSheets, takeSheets } from './sheets'
import { readShell, sharedAttributes, shareHeads } from './shell'
import { ShownSpaces } from './spaces'
import type { ProjectComponent, ProjectNode, SiteProject } from './types'

export { readPageAbout, type PageAbout, type SiteAbout } from './about'
export type * from './types'

/** One screen of the document, as a page of the site to be. */
export interface SitePageSource {
  name: string
  slug: string
  route: string
  /** Rules it starts from, before its own. */
  base: string
  /** The page's HTML, each element marked with the id of its layer, its images embedded. */
  html: string
  /** What the design says of the page, beside what its code does. */
  about?: PageAbout
}

export interface SiteSource {
  name: string
  graph: SceneGraph
  pages: SitePageSource[]
  /** What runs the controls of the pages, if they have any. */
  script?: string
  /** Fonts the pages use, in a folder `fonts/`. */
  fonts: WebFontFaceAsset[]
  /** Where a click on a layer leads, by the layer's id. */
  links: ReadonlyMap<string, string>
  about?: SiteAbout
  /** Files to serve that no page draws, such as its icon, by their path from the root. */
  files?: ExportHTMLFile[]
}

/** The folder the files of a site go in, which its addresses leave out. */
const ROOT = 'public'

function titleOf({ head }: PageNodes): string | undefined {
  const title = head.find((node) => node.type === 'element' && node.tag === 'title')
  const text = title?.type === 'element' ? title.children.at(0) : undefined
  return text?.type === 'text' ? text.text.trim() : undefined
}

/** What every page of the site has in its head, or has the layout say in its own way. */
const isLayouts = (node: ProjectNode) =>
  node.type === 'element' &&
  (node.tag === 'title' ||
    (node.tag === 'meta' &&
      ('charset' in node.attributes || plainValue(node.attributes.name) === 'viewport')))

/** The components that something still uses, once what was found first is put together. */
function usedComponents(
  components: readonly ProjectComponent[],
  roots: readonly ProjectNode[][]
): ProjectComponent[] {
  const byName = new Map(components.map((component) => [component.name, component]))
  const used = new Set<ProjectComponent>()
  const visit = (nodes: readonly ProjectNode[]) => {
    for (const node of everyNode(nodes)) {
      const component = node.type === 'use' ? byName.get(node.component) : undefined
      if (!component || used.has(component)) continue
      used.add(component)
      visit(component.tree)
    }
  }
  roots.forEach(visit)
  return components.filter((component) => used.has(component))
}

/** Puts the screens of a document together as a site, for a framework's writer to write. */
export async function siteProject(source: SiteSource): Promise<SiteProject> {
  const { name, graph, links, fonts } = source
  const images = imageFileCollector(ROOT)
  const fromPage = images.linkFrom(ROOT)
  // From the root of the site, so that a page finds them wherever it is.
  const link = (bytes: Uint8Array) => {
    const path = fromPage(bytes)
    return path && `/${path}`
  }
  const all = source.pages.flatMap(({ base, html }) => [base, html]).join('\n')
  const keyframes = printedCSS(animationKeyframesCSS(all), true).trim()
  const read = source.pages.map(({ base, html, route, about = {} }) => {
    const { page, css } = takeSheets(readPage(replaceHTMLDataImages(html, link)))
    introduce(page, about, source.about ?? {}, route)
    const own = printedCSS(replaceDataImages(base, link), true).trim()
    return { page, css: compact([keyframes, own, css]).join('\n') }
  })
  const routes = new Routes(source.pages)
  const spaces = new ShownSpaces(read.map(({ css }) => css))
  for (const { page } of read) {
    spaces.settle(page.content)
    linkPages(page.content, routes, links)
  }

  const names = new ComponentNames()
  const contents = read.map(({ page }) => page.content)
  const fromDocument = documentComponents(graph, contents, names)
  const drafts = source.pages.map(({ slug }, at) => ({
    slug,
    content: contents[at].map(withoutLayers)
  }))
  const shell = readShell(drafts, names)
  const repeated = repeatedComponents(shell.contents, names)
  const sections = shell.contents.flatMap((content) => sectionComponents(content, names))

  const sheets = shareSheets(read.map((page) => page.css))
  const heads = shareHeads(read.map(({ page }) => page.head.filter((node) => !isLayouts(node))))
  const about = (part: 'html' | 'body') =>
    sharedAttributes(
      read.map(({ page }, at) => ({ slug: drafts[at].slug, attributes: page[part] }))
    )
  const [html, body] = [about('html'), about('body')]
  const components = [...fromDocument, ...shell.components, ...repeated, ...sections].map(
    (component) => ({ ...component, tree: component.tree.map(withoutLayers) })
  )
  const files: ExportHTMLFile[] = fonts.map(({ path, content }) => ({ path, content }))
  return {
    name,
    layout: {
      html: html.attributes,
      body: body.attributes,
      head: heads.shared,
      tree: shell.tree,
      usesPage: shell.usesPage || html.usesPage || body.usesPage
    },
    pages: source.pages.map((page, at) => ({
      name: page.name,
      slug: page.slug,
      route: page.route,
      title: titleOf(read[at].page) || page.name,
      head: heads.own[at],
      body: shell.contents[at],
      css: sheets.own[at]
    })),
    components: usedComponents(components, [shell.tree, ...shell.contents]),
    css: sheets.shared,
    script: source.script ?? '',
    fontCSS: printedCSS(await fontFaceStylesheet(fonts, { from: '' }), true),
    fonts: files,
    assets: [
      ...images
        .files()
        .map(({ path, content }) => ({ path: path.slice(ROOT.length + 1), content })),
      ...(source.files ?? []),
      ...searchFiles(
        source.about?.origin,
        source.pages.map(({ route }) => route)
      )
    ],
    keepsSpaces: spaces.everywhere
  }
}
