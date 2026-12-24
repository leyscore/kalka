import { isEmptyObject, pick } from 'es-toolkit'
import * as v from 'valibot'

import type { RenderResult } from '@kalka/design-jsx'
import type { PageRules } from '@kalka/dom-css/import'
import {
  cssClassKind,
  findCSSClass,
  setCSSClass,
  hasDarkCSS,
  WRITTEN_PAGE_CSS,
  writtenMarkup,
  type CSSDeclarations,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import {
  frameContainer,
  frameSheet,
  pageUsesClass,
  rememberFrameSheet
} from '#core/design-jsx/frame-css'
import {
  finishRenderPlacement,
  HTML_PAGE_WIDTH,
  resolveRenderPlacement,
  type RenderPlacement
} from '#core/design-jsx/placement'
import { declarationChanges } from '#core/editor/css-writes'
import type { FigmaAPI } from '#core/figma-api'
import { prepareSlotInsert } from '#core/figma-api/slots'
import { computeAllLayouts } from '#core/layout'
import { loadNewFaces } from '#core/text/prepare'
import {
  cssClassFromDeclarations,
  documentClassSheets,
  inferredClassKind,
  rememberClassCSS
} from '#core/tools/html/class-css'
import { codePlace, writeCode } from '#core/tools/html/code'
import { recordDesignStyle, styleComment } from '#core/tools/html/design-style'
import { addDrawing } from '#core/tools/html/drawing'
import { ESCAPED_HTML_NOTE, unescapedHTML } from '#core/tools/html/escaped'
import {
  instancePlaceholders,
  isOnlyInstance,
  swapInstancePlaceholders,
  type InstancePlaceholders
} from '#core/tools/html/instances'
import {
  asOnePage,
  BARE_PAGE_CSS,
  KEPT_PAGE_CSS,
  needsBody,
  pageBackground,
  rootRule,
  styleSheets,
  variablesInScope
} from '#core/tools/html/page-css'
import { withRemoteFiles } from '#core/tools/html/remote'
import { copySubtree } from '#core/tools/html/subtree'
import { nameTexts } from '#core/tools/html/texts'
import { keptCode } from '#core/tools/html/written'
import { flag, insertIndexInput, number, text } from '#core/tools/input'
import { RUN, defineTool } from '#core/tools/schema'

/** Said once for every class, so the result names only the properties. */
const CLASS_CSS_NOTE =
  'The layers just written have this CSS, so there is nothing to fix. The document classes do not hold it: a later layer that names one sets these itself.'

/** How many children of each written layer the result lists. */
const MAX_LISTED_CHILDREN = 24

interface ListedLayer {
  id: string
  name: string
  type: string
  children?: { id: string; name: string }[]
}

/** The layers written, with a skeleton's placeholders, so later calls can fill each of them. */
function listed(graph: SceneGraph, layers: readonly ListedLayer[]): ListedLayer[] {
  return layers.map(({ id, name, type }) => {
    const children = graph
      .getChildren(id)
      .slice(0, MAX_LISTED_CHILDREN)
      .map((child) => ({ id: child.id, name: child.name }))
    return children.length > 0 ? { id, name, type, children } : { id, name, type }
  })
}

/** CSS the width of the window decides: `@media` rules and viewport units. */
const WINDOW_CSS = /@media\b|\d(?:[sld]?v(?:w|i|min|max))\b/

/** How wide the window of a layer written into `parentId` is: its artboard's width. */
function windowWidth(graph: SceneGraph, parentId: string): number {
  let node = graph.getNode(parentId)
  if (!node || node.type === 'CANVAS') return HTML_PAGE_WIDTH
  while (node.parentId) {
    const parent = graph.getNode(node.parentId)
    if (!parent || parent.type === 'CANVAS') break
    node = parent
  }
  return Math.max(1, Math.round(node.width))
}

/**
 * The classes the page styles itself: those of its own sheet, and those of the HTML going into it
 * that no layer there has yet.
 */
async function ownClasses(
  graph: SceneGraph,
  parentId: string,
  pageSheet: string,
  html: string
): Promise<Set<string>> {
  const { classesStyledBy } = await import('@kalka/dom-css/import')
  const own = classesStyledBy(pageSheet)
  for (const name of classesStyledBy(styleSheets(html)))
    if (!own.has(name) && !pageUsesClass(graph, parentId, name)) own.add(name)
  return own
}

/**
 * Whether a section says itself where it goes in its frame, such as `bottom: 48px`, instead of
 * where its placeholder was: placed from its own size, it can be taller than the placeholder.
 */
function placesItself(section: SceneNode, args: { replace_id?: string; x?: number; y?: number }) {
  return (
    args.replace_id !== undefined &&
    args.x === undefined &&
    args.y === undefined &&
    section.layoutPositioning === 'ABSOLUTE' &&
    (section.x !== 0 || section.y !== 0)
  )
}

/** Gives a written layer the page's custom properties the layers around it do not define so. */
function definePageVariables(graph: SceneGraph, id: string, variables: CSSDeclarations): void {
  const node = graph.getNode(id)
  if (!node) return
  const inherited = node.parentId ? variablesInScope(graph, node.parentId) : {}
  const missing: CSSDeclarations = Object.fromEntries(
    Object.entries(variables).filter(([name, value]) => inherited[name] !== value)
  )
  if (!isEmptyObject(missing)) graph.updateNode(id, { style: { ...missing, ...node.style } })
}

/** Paints a page's background on the one layer written for it, unless that layer paints its own. */
function paintPageBackground(graph: SceneGraph, id: string, background: string | undefined): void {
  const node = graph.getNode(id)
  if (!background || node?.type !== 'FRAME' || node.fills.length > 0) return
  if (Object.keys(node.style).some((property) => property.startsWith('background'))) return
  // A plain color is a fill the inspector edits; an image or a gradient stays the CSS it is.
  const color = declarationChanges(graph, node, { 'background-color': background })
  const { fills, style } = color.fills?.length
    ? { fills: color.fills }
    : declarationChanges(graph, node, { background })
  graph.updateNode(id, { ...(fills && { fills }), ...(style && { style }) })
}

/**
 * Keeps the class rules of written HTML as document classes, so the layers that name them share
 * one style, also in HTML written later; a class the document already has is left as it is. A
 * class no written layer uses yet takes the kind its declarations style.
 */
async function registerClasses(
  graph: SceneGraph,
  html: string,
  written: readonly SceneNode[],
  variables: CSSDeclarations
): Promise<Record<string, string[]>> {
  const { parseClassRules } = await import('@kalka/dom-css/import')
  const nodes = written.flatMap((root) => [
    root,
    ...graph.flattenTree(root.id).map((entry) => entry.node)
  ])
  const drawn = new Set(nodes.map((node) => node.id))
  const ignored: Record<string, string[]> = {}
  for (const rule of parseClassRules(styleSheets(html))) {
    if (findCSSClass(graph, rule.name)) continue
    const user = nodes.find((node) => node.htmlClasses.includes(rule.name))
    const kind = user ? cssClassKind(user) : inferredClassKind(rule.declarations)
    const made = await cssClassFromDeclarations(rule.name, kind, rule.declarations, variables)
    setCSSClass(graph, made.cssClass, drawn)
    rememberClassCSS(graph, rule.name, rule.declarations)
    // What the browser inherits from the rule, such as a button's font for its label, the
    // layers already have; only a later layer naming the class relies on the class itself.
    const left = Object.keys(made.ignored)
    if (left.length > 0) ignored[rule.name] = left
  }
  return ignored
}

/**
 * Writes HTML into the code of the page around its place, as it is, when that page's code is
 * kept; null when it is not, or cannot take it.
 */
async function writeInCode(
  graph: SceneGraph,
  html: string,
  { parentId, insertIndex, replaceId, x, y }: RenderPlacement
): Promise<SceneNode[] | null> {
  const place = replaceId ? { replace: replaceId } : { parent: parentId, index: insertIndex }
  const layer = codePlace(graph, place)
  if (!layer?.artboard.written || layer.artboard.id === replaceId) return null
  // The page is drawn from its code alone, so the document's classes come along.
  const { html: pageCode } = layer.artboard.written
  const own = await ownClasses(graph, parentId, styleSheets(pageCode), html)
  const { written, edited } = await documentClassSheets(graph, own)
  const classSheet = written + edited
  const kept = pageCode.includes(classSheet) ? '' : classSheet
  const code = await keptCode(graph, html, kept)
  const layers = await writeCode(graph, place, code.html)
  if (layers?.length === 1 && !replaceId && (x !== undefined || y !== undefined))
    graph.updateNode(layers[0].id, { x: x ?? layers[0].x, y: y ?? layers[0].y })
  return layers
}

/** {@link writeInCode} and what the tool then answers; null when it wrote nothing. */
async function inPageCode(
  figma: FigmaAPI,
  { html, asked, missing }: InstancePlaceholders,
  placement: RenderPlacement,
  read: { html: string; variables: CSSDeclarations }
) {
  const { graph } = figma
  const written = await writeInCode(graph, html, placement)
  if (!written) return null
  const swapped = await swapInstancePlaceholders(
    figma,
    written.map(({ id }) => id),
    asked
  )
  const layers = written.flatMap(({ id }) => graph.getNode(swapped.get(id) ?? id) ?? [])
  const ignored = await registerClasses(graph, read.html, layers, read.variables)
  computeAllLayouts(graph, placement.pageId)
  return {
    layers: listed(graph, layers),
    ...writingNotes(ignored, false, missing)
  }
}

/** Whether a page has a background and dark colors, which it paints behind its one element. */
const paintsInTheDark = (html: string, page: PageRules): boolean =>
  hasDarkCSS(html) && pageBackground(page) !== undefined

/** Whether what is written onto a page of the document is one with its body, not an element alone. */
function isWholePage(
  roots: readonly SceneNode[],
  {
    html,
    page,
    width,
    keepsCode
  }: { html: string; page: PageRules; width: number; keepsCode: boolean }
): boolean {
  if (roots.length > 1) return true
  if (!keepsCode) return false
  return needsBody(page, roots[0]) || (roots[0].width === width && paintsInTheDark(html, page))
}

/** What the agent is told of the HTML that did not go in as it was sent. */
const writingNotes = (
  ignored: Record<string, string[]>,
  decoded: boolean,
  missing: string[]
): { [note: string]: unknown } => ({
  ...(!isEmptyObject(ignored) && {
    class_css_not_kept: { note: CLASS_CSS_NOTE, properties: ignored }
  }),
  ...(decoded && { note: ESCAPED_HTML_NOTE }),
  ...(missing.length > 0 && { missing_components: missing })
})

export const writeHTML = defineTool({
  name: 'write_html',
  description:
    'Write HTML and CSS into the design as editable layers: elements become frames and text, flex layouts become auto layout, inline styles and <style> rules are kept, and a rule for one class (.btn { ... }) becomes a document class its layers share. Scripts and event handlers are dropped; a kalka-image:<hash> source from get_html is the document image it names. <kalka-instance component="Button"></kalka-instance>, with a component name or id, places an instance of it, so sections are composed from the design system components. data-kalka-name="Hero" names an element\'s layer. Use parent_id to write into a frame and replace_id to replace a layer, by its id, or by its name while it is empty. Build a new page or screen so the person sees it grow, in one turn: the first call writes its frame with the shared classes in <style> and one empty, named placeholder per section or region at its size, and the next calls, sent together with it, write each section with replace_id set to its placeholder\'s name, top to bottom. A dialog, a card or a single section is one call. Set done on the last call: its result shows the finished screen as get_screenshot does, and ends your work on it.',
  requiresCanvasKit: false,
  execution: RUN.editAsync,
  input: v.strictObject({
    html: v.pipe(
      v.string(),
      v.minLength(1),
      v.description('HTML to write, optionally with <style>')
    ),
    parent_id: v.optional(text('Frame or page to write into')),
    replace_id: v.optional(
      text(
        'Layer to replace, by id, or by name for an empty placeholder; the new layers take its place'
      )
    ),
    insert_index: insertIndexInput,
    x: v.optional(number('X position of the first layer')),
    y: v.optional(number('Y position of the first layer')),
    done: v.optional(
      flag(
        'True on the write that completes the screen: the result comes with its picture, lint and layers, so no get_screenshot or finish_working_on_nodes is needed'
      )
    )
  }),
  execute: async (figma, args) => {
    const [{ htmlToSceneGraph }, { parsePageRules }, { resolveHTMLImageReferences }] =
      await Promise.all([
        import('@kalka/dom-css'),
        import('@kalka/dom-css/import'),
        import('#core/tools/html/images')
      ])
    // Images `get_html` named by reference come back as the document's own.
    const sent = unescapedHTML(args.html)
    const written = { ...sent, ...(await withRemoteFiles(figma.graph, { html: sent.html })) }
    const placeholders = instancePlaceholders(figma.graph, written.html)
    const html = resolveHTMLImageReferences(figma.graph, placeholders.html, { shown: true })
    const graph = figma.graph
    const placement = resolveRenderPlacement(graph, args, figma.currentPageId)
    const page = parsePageRules(styleSheets(html))
    const inherited = variablesInScope(graph, placement.parentId)
    let width = windowWidth(graph, placement.parentId)
    const onPage = placement.parentId === placement.pageId
    const inCode = await inPageCode(figma, placeholders, placement, {
      html,
      variables: { ...inherited, ...page.variables }
    })
    if (inCode) return { ...inCode, ...writingNotes({}, written.decoded, []) }
    // Classes written earlier style this HTML as they will on the canvas; its own rules win.
    const pageSheet = frameSheet(graph, placement.parentId)
    const own = await ownClasses(graph, placement.parentId, pageSheet, html)
    const classes = await documentClassSheets(graph, own)
    const code =
      onPage && !isOnlyInstance(placeholders)
        ? await keptCode(graph, placeholders.html, classes.written + classes.edited)
        : null
    const pageCSS = code ? WRITTEN_PAGE_CSS : ''
    const sheet = `<style>${pageCSS}${classes.written}${pageSheet}${rootRule(inherited)}${classes.edited}</style>`
    const container = frameContainer(graph, placement)
    // Kept code is read as it is shown, so each layer knows the element it stands for.
    const markup = () => {
      const shown = code ? writtenMarkup(code, width) : undefined
      return shown === undefined ? html : resolveHTMLImageReferences(graph, shown, { shown: true })
    }
    const bare = code ? KEPT_PAGE_CSS : BARE_PAGE_CSS
    const importHTML = async (source: string) => {
      const imported = await htmlToSceneGraph(`${sheet}${source}<style>${bare}</style>`, {
        pageName: 'HTML',
        compute: { windowWidth: width, container, offline: code !== null },
        addDrawing: code ? addDrawing : undefined
      })
      return {
        imported,
        roots: imported.getPages().flatMap((page) => imported.getChildren(page.id))
      }
    }
    let { imported, roots } = await importHTML(markup())
    if (await loadNewFaces(imported, graph.interVersion))
      ({ imported, roots } = await importHTML(markup()))
    if (roots.length === 0) return { error: 'The HTML has no visible elements' }
    const wrapped = onPage && isWholePage(roots, { html, page, width, keepsCode: code !== null })
    if (wrapped)
      ({ imported, roots } = await importHTML(asOnePage(markup(), page, HTML_PAGE_WIDTH)))
    else if (onPage && roots[0].width !== width && WINDOW_CSS.test(html)) {
      // A screen written at its own width, such as a phone's, is the window its CSS reads.
      width = Math.max(1, Math.round(roots[0].width))
      ;({ imported, roots } = await importHTML(markup()))
    }
    nameTexts(imported, roots, code)
    for (const [hash, bytes] of imported.images) graph.images.set(hash, bytes)
    prepareSlotInsert(graph, placement.parentId)
    const drawn = roots.map((root, index) => {
      const created = copySubtree(imported, root, graph, placement.parentId)
      if (code) graph.updateNode(created.id, { written: code })
      if (wrapped) graph.updateNode(created.id, { name: 'Page' })
      else definePageVariables(graph, created.id, page.variables)
      if (onPage && !wrapped) paintPageBackground(graph, created.id, pageBackground(page))
      rememberFrameSheet(graph, created.id, styleSheets(html))
      if (index === 0 && (placement.x !== undefined || placement.y !== undefined)) {
        const { x, y } = placesItself(created, args) ? created : placement
        graph.updateNode(created.id, { x: x ?? created.x, y: y ?? created.y })
      }
      return created.id
    })
    const swapped = await swapInstancePlaceholders(figma, drawn, placeholders.asked)
    const results: RenderResult[] = drawn.flatMap((id) => {
      const layer = graph.getNode(swapped.get(id) ?? id)
      return layer ? pick(layer, ['id', 'name', 'type', 'childIds']) : []
    })
    finishRenderPlacement(graph, results, placement)
    const ignored = await registerClasses(
      graph,
      html,
      results.flatMap((result) => graph.getNode(result.id) ?? []),
      { ...inherited, ...page.variables }
    )
    const style = styleComment(written.html)
    if (style) recordDesignStyle(graph, placement.pageId, style)
    return {
      layers: listed(graph, results),
      ...(style && { style_recorded: style }),
      ...writingNotes(ignored, written.decoded, placeholders.missing)
    }
  }
})
