import type { Page } from '@playwright/test'

import type * as Importer from '@kalka/dom-css/browser'
import type { SceneNode } from '@kalka/scene-graph'

interface WebPage {
  html: string
  css?: string
  /** The width of the screen it is laid out on. */
  screen?: number
  /** Where the importer lays it out to measure it: a frame of its own, unless said. */
  measuredIn?: 'iframe' | 'shadow-root'
}

/** An element of the page, with the styles the importer read for it. */
interface ImportedElement {
  tag: string
  classes: string[]
  styles: Record<string, string>
}

interface ImportedLayer extends SceneNode {
  /** What its image fills draw, as text: the markup of an SVG. */
  picture: string
  /** The size in bytes of the image that fills it. */
  pictureSize: number
}

/** A web page as Kalka imports it, laid out by the browser the tests run in. */
export class ImportedPage {
  constructor(
    readonly elements: ImportedElement[],
    readonly layers: ImportedLayer[]
  ) {}

  /** The styles of the first element with this tag or class. */
  styles(name: string): Record<string, string> {
    const found = this.elements.find(({ tag, classes }) => tag === name || classes.includes(name))
    if (!found) throw new Error(`The page has no ${name}`)
    return found.styles
  }

  /** The layer with this name, which must exist. */
  layer(name: string): ImportedLayer {
    const found = this.layers.find((layer) => layer.name === name)
    if (!found) {
      const names = this.layers.map((layer) => layer.name).join(', ')
      throw new Error(`No layer is named ${name}, only ${names}`)
    }
    return found
  }

  /** The words of its text layers, in order. */
  get words(): string[] {
    return this.layers.filter(({ type }) => type === 'TEXT').map(({ text }) => text)
  }
}

/** Imports a web page in a browser page of the app, as pasting its HTML does. */
export async function importWebPage(page: Page, source: WebPage): Promise<ImportedPage> {
  if (page.url() === 'about:blank') await page.goto('/?test')
  const { elements, layers } = await page.evaluate(async ({ html, css, screen, measuredIn }) => {
    const path = '/@id/@kalka/dom-css/browser'
    const importer: typeof Importer = await import(path)
    const options = { cssText: css, sandbox: measuredIn, compute: { viewportWidth: screen } }

    const read: ImportedElement[] = []
    const { children } = await importer.browserHTMLToDesignDocument(html, options)
    const queue = [...children]
    for (let node = queue.shift(); node; node = queue.shift()) {
      if (node.type !== 'element') continue
      const { tagName, attrs, computedStyle = {} } = node
      const classes = attrs.class ? attrs.class.split(' ') : []
      const styles = Object.entries(computedStyle).map(([name, value]) => [name, String(value)])
      read.push({ tag: tagName, classes, styles: Object.fromEntries(styles) })
      queue.unshift(...node.children)
    }

    const graph = await importer.browserHTMLToSceneGraph(html, options)
    const drawn: ImportedLayer[] = []
    const visit = (id: string) => {
      const node = graph.getNode(id)
      if (!node) return
      const pictures = node.fills.flatMap(
        ({ imageHash }) => graph.images.get(imageHash ?? '') ?? []
      )
      drawn.push({
        ...node,
        textPicture: null,
        picture: pictures.map((bytes) => new TextDecoder().decode(bytes)).join(''),
        pictureSize: pictures.reduce((size, bytes) => size + bytes.length, 0)
      })
      node.childIds.forEach(visit)
    }
    for (const { childIds } of graph.getPages()) childIds.forEach(visit)
    return { elements: read, layers: drawn }
  }, source)
  return new ImportedPage(elements, layers)
}
