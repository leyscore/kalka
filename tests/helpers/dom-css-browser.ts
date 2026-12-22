import process from 'node:process'

import { test, type Page } from '@playwright/test'

import type * as DomCSS from '@kalka/dom-css'
import type * as DomCSSExport from '@kalka/dom-css/export'
import type * as Scene from '@kalka/scene-graph'

/** What `@kalka/dom-css` does in a real browser. Vite serves its modules to the page by path. */
const MODULES = {
  browser: '/@id/@kalka/dom-css/browser',
  export: '/@id/@kalka/dom-css/export',
  runtime: `/@fs${process.cwd()}/packages/dom-css/src/runtime/browser.ts`,
  scene: '/@id/@kalka/scene-graph'
}

/** Modules load only on the app's own origin. */
async function openApp(page: Page): Promise<void> {
  const { baseURL } = test.info().project.use
  if (!baseURL) throw new Error('This project has no baseURL')
  const { origin } = new URL(baseURL)
  if (!page.url().startsWith(`${origin}/`)) await page.goto(origin)
}

export const setStyledContent = (page: Page, css: string, body: string): Promise<void> =>
  page.setContent(`<style>${css}</style>${body}`)

export function computedStyleProperties(page: Page, selector: string, names: readonly string[]) {
  return page.locator(selector).evaluate((element, wanted) => {
    const style = getComputedStyle(element)
    const values: Record<string, string> = {}
    for (const name of wanted) values[name] = style.getPropertyValue(name)
    return values
  }, names)
}

export async function browserRuntimeComputeStyles(
  page: Page,
  design: DomCSS.DesignDocument,
  css: string,
  sandbox: 'shadow-root' | 'iframe' = 'iframe'
): Promise<DomCSS.DesignDocument> {
  await openApp(page)
  return page.evaluate(
    async ([path, input, styles, mode]) => {
      const runtime: Pick<typeof DomCSS, 'createBrowserCSSRuntime'> = await import(path)
      return runtime
        .createBrowserCSSRuntime({ document, sandbox: mode })
        .computeStyles(input, styles)
    },
    [MODULES.runtime, design, css, sandbox] as const
  )
}

/** The document that a page of HTML imports as, kept in the browser. */
async function importedHTML(
  page: Page,
  html: string,
  options: Pick<DomCSS.BrowserHTMLToSceneGraphOptions, 'cssText' | 'compute'>
) {
  await openApp(page)
  await page.setContent('<main></main>')
  return page.evaluateHandle(
    async ([path, source, given]) => {
      const { browserHTMLToSceneGraph }: typeof DomCSS = await import(path)
      return browserHTMLToSceneGraph(source, given)
    },
    [MODULES.browser, html, options] as const
  )
}

type ImportedDocument = Awaited<ReturnType<typeof importedHTML>>

/** The box, the auto layout and the kept CSS of the only layer of the page. */
const onlyLayer = (document: ImportedDocument) =>
  document.evaluate((graph) => {
    const [layer] = graph.getChildren(graph.getPages()[0].id)
    if (!layer) return null
    const { type, width, height, layoutMode, itemSpacing, paddingLeft, cornerRadius, style } = layer
    return { type, width, height, layoutMode, itemSpacing, paddingLeft, cornerRadius, style }
  })

export const publicBrowserHTMLSceneGraph = async (page: Page, html: string, cssText = '') =>
  onlyLayer(await importedHTML(page, html, { cssText }))

/** The same for JSX: a card with these classes and a title. */
export async function publicBrowserSceneGraph(page: Page, classNames: string[], cssText: string) {
  await openApp(page)
  await page.setContent('<main></main>')
  const document = await page.evaluateHandle(
    async ([path, className, styles]) => {
      const { browserJSXToSceneGraph, jsx }: typeof DomCSS = await import(path)
      const card = jsx('article', { class: className, children: jsx('h1', { children: 'Kalka' }) })
      return browserJSXToSceneGraph(card, { cssText: styles })
    },
    [MODULES.browser, classNames.join(' '), cssText] as const
  )
  return onlyLayer(document)
}

/** What the only layer of the page, an image, became. */
export async function publicBrowserImageNode(page: Page, html: string, cssText: string) {
  const document = await importedHTML(page, html, { cssText })
  return document.evaluate((graph) => {
    const [image] = graph.getChildren(graph.getPages()[0].id)
    if (!image) return null
    const { type, width, height, fills } = image
    const [fill] = fills
    const isImage = fill?.type === 'IMAGE'
    return {
      type,
      width,
      height,
      fillType: fill?.type,
      imageScaleMode: isImage ? fill.imageScaleMode : undefined,
      hasImageBytes: isImage && graph.images.has(fill.imageHash ?? '')
    }
  })
}

export async function publicBrowserTextNode(page: Page, html: string, cssText: string) {
  const document = await importedHTML(page, html, { cssText })
  return document.evaluate((graph) => [...graph.nodesOfType('TEXT')][0])
}

/** Every layer a page imports as, measured at a desktop width, in tree order. */
export async function publicBrowserHTMLLayers(page: Page, html: string) {
  const document = await importedHTML(page, html, { compute: { viewportWidth: 800 } })
  return document.evaluate((graph) => {
    // What an image fill draws, read as text: an SVG's markup.
    const drawn = (fill: Scene.Fill) => {
      const bytes = fill.type === 'IMAGE' && graph.images.get(fill.imageHash ?? '')
      return bytes ? new TextDecoder().decode(bytes) : ''
    }
    const within = (parentId: string): Scene.SceneNode[] =>
      graph.getChildren(parentId).flatMap((layer) => [layer, ...within(layer.id)])

    return graph
      .getPages()
      .flatMap(({ id }) => within(id))
      .map(({ fills, style, ...layer }) => ({
        ...layer,
        style: { ...style } as Record<string, string>,
        fills: fills.map((fill): string => fill.type),
        imageText: fills.map(drawn).join('')
      }))
  })
}

/**
 * The token stylesheet of a theme with a gutter and a gap, written in the page, whose own CSS
 * parser then checks it: a mode and a value here would close their rule and must be left out.
 */
export async function browserTokenStylesheet(page: Page) {
  await openApp(page)
  return page.evaluate(async ({ export: exportPath, scene }) => {
    const { tokenStylesheet }: typeof DomCSSExport = await import(exportPath)
    const { SceneGraph }: typeof Scene = await import(scene)
    const graph = new SceneGraph()
    const modes = [
      { modeId: 'light', name: 'Light' },
      { modeId: 'dark', name: 'Dark' },
      { modeId: 'evil', name: 'Evil', condition: '.x } body { display: none' }
    ]
    const theme = { id: 'theme', name: 'Theme', defaultModeId: 'light', variableIds: [], modes }
    graph.addCollection(theme)

    const variable = (name: string) => ({
      id: name.toLowerCase(),
      name,
      collectionId: theme.id,
      description: '',
      hiddenFromPublishing: false
    })
    const [white, black, red] = [
      { r: 1, g: 1, b: 1, a: 1 },
      { r: 0, g: 0, b: 0, a: 1 },
      { r: 1, g: 0, b: 0, a: 1 }
    ]
    const surface = { light: white, dark: black, evil: red }
    graph.addVariable({ ...variable('Surface'), type: 'COLOR', valuesByMode: surface })
    // A length that CSS works out on light, and its number on the others.
    const length = (pixels: number, css: string) => ({
      type: 'FLOAT' as const,
      valuesByMode: { light: pixels, dark: pixels, evil: pixels },
      expressions: { light: { css, resolved: pixels } }
    })
    const gutter = length(24, 'clamp(1rem, 4vw, 2rem)')
    graph.addVariable({ ...variable('Gutter'), ...gutter, scopes: ['GAP'] })
    graph.addVariable({ ...variable('Gap'), ...length(8, '1px; } body { display: none') })

    const { css, issues } = await tokenStylesheet(graph, { format: 'css' })
    return { css, issues: issues.map(({ message }) => message) }
  }, MODULES)
}
