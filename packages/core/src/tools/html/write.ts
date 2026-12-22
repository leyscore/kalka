import { isEmptyObject } from 'es-toolkit'
import * as v from 'valibot'

import type { RenderResult } from '@kalka/design-jsx'
import type { CSSComputeOptions } from '@kalka/dom-css'
import type { PageRules } from '@kalka/dom-css/import'
import {
  cssClassKind,
  findCSSClass,
  setCSSClass,
  writtenMarkup,
  type CSSDeclarations,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import {
  finishRenderPlacement,
  HTML_PAGE_WIDTH,
  inheritedTextStyle,
  resolveRenderPlacement
} from '#core/design-jsx/placement'
import { declarationChanges } from '#core/editor/css-writes'
import {
  cssClassFromDeclarations,
  documentClassSheet,
  inferredClassKind,
  rememberClassCSS
} from '#core/tools/html/class-css'
import { recordDesignStyle, styleComment, type DesignStyle } from '#core/tools/html/design-style'
import { ESCAPED_HTML_NOTE, unescapedHTML } from '#core/tools/html/escaped'
import { instancePlaceholders, swapInstancePlaceholders } from '#core/tools/html/instances'
import {
  BARE_BOX_CSS,
  BARE_PAGE_CSS,
  inlineCSS,
  pageBackground,
  rootRule,
  styleSheets,
  variablesInScope
} from '#core/tools/html/page-css'
import { keptCode } from '#core/tools/html/written'
import { insertIndexInput, number, text } from '#core/tools/input'
import { RUN, defineTool } from '#core/tools/schema'

/**
 * Recreates an imported subtree in the document, under `parentId`. The imported graph is dropped
 * once written, so its values move to the document as they are, without a copy.
 */
function copySubtree(
  from: SceneGraph,
  node: SceneNode,
  to: SceneGraph,
  parentId: string
): SceneNode {
  const { id: _id, childIds, parentId: _parentId, ...props } = node
  const created = to.createNode(node.type, parentId, { ...props, childIds: [] })
  for (const childId of childIds) {
    const child = from.getNode(childId)
    if (child) copySubtree(from, child, to, created.id)
  }
  return created
}

/** Said once for every class, so the result names only the properties. */
const CLASS_CSS_NOTE =
  'The layers just written have this CSS, so there is nothing to fix. The document classes do not hold it: a later layer that names one sets these itself.'

/** How many children of each written layer the result lists. */
const MAX_LISTED_CHILDREN = 24

/**
 * Several elements written onto a page follow one another, as in a browser's body and in the
 * preview drawn while they stream, so they become one frame laid out like that body.
 */
function asOnePage(html: string, { variables, body }: PageRules): string {
  const style = inlineCSS({ width: `${HTML_PAGE_WIDTH}px`, ...variables, ...body })
  return `<div style="${style}">${html}</div>`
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

/** The frame HTML is written into, which places and styles it; a page does neither. */
function containerOf(graph: SceneGraph, parentId: string): CSSComputeOptions['container'] {
  const parent = graph.getNode(parentId)
  if (!parent || parent.type === 'CANVAS') return undefined
  const { width, height } = parent
  return { width, height, style: inheritedTextStyle(graph, parentId) }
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
  const ignored: Record<string, string[]> = {}
  for (const rule of parseClassRules(styleSheets(html))) {
    rememberClassCSS(graph, rule.name, rule.declarations)
    if (findCSSClass(graph, rule.name)) continue
    const user = nodes.find((node) => node.htmlClasses.includes(rule.name))
    const kind = user ? cssClassKind(user) : inferredClassKind(rule.declarations)
    const made = await cssClassFromDeclarations(rule.name, kind, rule.declarations, variables)
    setCSSClass(graph, made.cssClass)
    // What the browser inherits from the rule, such as a button's font for its label, the
    // layers already have; only a later layer naming the class relies on the class itself.
    const left = Object.keys(made.ignored)
    if (left.length > 0) ignored[rule.name] = left
  }
  return ignored
}

export const writeHTML = defineTool({
  name: 'write_html',
  description:
    'Write HTML and CSS into the design as editable layers: elements become frames and text, flex layouts become auto layout, inline styles and <style> rules are kept, and a rule for one class (.btn { ... }) becomes a document class its layers share. Scripts and event handlers are dropped; a kalka-image:<hash> source from get_html is the document image it names. <kalka-instance component="Button"></kalka-instance>, with a component name or id, places an instance of it, so sections are composed from the design system components. data-kalka-name="Hero" names an element\'s layer. Use parent_id to write into a frame and replace_id to replace a layer, by its id, or by its name while it is empty. Build a new page or screen so the person sees it grow, in one turn: the first call writes its frame with the shared classes in <style> and one empty, named placeholder per section or region at its size, and the next calls, sent together with it, write each section with replace_id set to its placeholder\'s name, top to bottom. A dialog, a card or a single section is one call.',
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
    y: v.optional(number('Y position of the first layer'))
  }),
  execute: async (figma, args) => {
    const [{ htmlToSceneGraph }, { parsePageRules }, { resolveHTMLImageReferences }] =
      await Promise.all([
        import('@kalka/dom-css'),
        import('@kalka/dom-css/import'),
        import('#core/tools/html/images')
      ])
    // Images `get_html` named by reference come back as the document's own.
    const written = unescapedHTML(args.html)
    const placeholders = instancePlaceholders(figma.graph, written.html)
    const html = resolveHTMLImageReferences(figma.graph, placeholders.html)
    // Classes written earlier style this HTML as they will on the canvas; its own rules win.
    const classSheet = await documentClassSheet(figma.graph)
    const graph = figma.graph
    const placement = resolveRenderPlacement(graph, args, figma.currentPageId)
    const page = parsePageRules(styleSheets(html))
    const inherited = variablesInScope(graph, placement.parentId)
    const container = containerOf(graph, placement.parentId)
    let width = windowWidth(graph, placement.parentId)
    const onPage = placement.parentId === placement.pageId
    const placesInstances = placeholders.html !== written.html
    const code = onPage && !placesInstances ? await keptCode(graph, written.html, classSheet) : null
    // Kept code is drawn by the browser alone, whose own font its text falls back to.
    const font = code ? 'html{font-family:initial}' : ''
    const sheet = `<style>${font}${rootRule(inherited)}${classSheet}</style>`
    // Kept code is read as it is shown, so each layer knows the element it stands for.
    const markup = () => {
      const shown = code ? writtenMarkup(code, width) : undefined
      return shown === undefined ? html : resolveHTMLImageReferences(graph, shown)
    }
    const bare = code ? BARE_BOX_CSS : BARE_PAGE_CSS
    const importHTML = async (source: string) => {
      const imported = await htmlToSceneGraph(`${sheet}${source}<style>${bare}</style>`, {
        pageName: 'HTML',
        compute: { windowWidth: width, container }
      })
      return {
        imported,
        roots: imported.getPages().flatMap((page) => imported.getChildren(page.id))
      }
    }
    let { imported, roots } = await importHTML(markup())
    if (roots.length === 0) return { error: 'The HTML has no visible elements' }
    const wrapped = onPage && roots.length > 1
    if (wrapped) ({ imported, roots } = await importHTML(asOnePage(markup(), page)))
    else if (onPage && roots[0].width !== width && WINDOW_CSS.test(html)) {
      // A screen written at its own width, such as a phone's, is the window its CSS reads.
      width = Math.max(1, Math.round(roots[0].width))
      ;({ imported, roots } = await importHTML(markup()))
    }
    for (const [hash, bytes] of imported.images) graph.images.set(hash, bytes)
    const results: RenderResult[] = roots.map((root, index) => {
      const created = copySubtree(imported, root, graph, placement.parentId)
      if (code) graph.updateNode(created.id, { written: code })
      if (wrapped) graph.updateNode(created.id, { name: 'Page' })
      else definePageVariables(graph, created.id, page.variables)
      if (onPage && !wrapped) paintPageBackground(graph, created.id, pageBackground(page))
      if (index === 0 && (placement.x !== undefined || placement.y !== undefined)) {
        graph.updateNode(created.id, { x: placement.x ?? created.x, y: placement.y ?? created.y })
      }
      return { id: created.id, name: created.name, type: created.type, childIds: created.childIds }
    })
    swapInstancePlaceholders(
      graph,
      results.map((result) => result.id),
      placeholders.components
    )
    finishRenderPlacement(graph, results, placement)
    const ignored = await registerClasses(
      graph,
      html,
      results.flatMap((result) => graph.getNode(result.id) ?? []),
      { ...inherited, ...page.variables }
    )
    const reply: {
      layers: {
        id: string
        name: string
        type: string
        children?: { id: string; name: string }[]
      }[]
      class_css_not_kept?: { note: string; properties: Record<string, string[]> }
      note?: string
      missing_components?: string[]
      style_recorded?: DesignStyle
    } = {
      layers: results.map(({ id, name, type }) => {
        // A skeleton's placeholders, so the next calls can fill each with replace_id.
        const children = graph
          .getChildren(id)
          .slice(0, MAX_LISTED_CHILDREN)
          .map((child) => ({ id: child.id, name: child.name }))
        return children.length > 0 ? { id, name, type, children } : { id, name, type }
      })
    }
    const style = styleComment(written.html)
    if (style) {
      recordDesignStyle(graph, placement.pageId, style)
      reply.style_recorded = style
    }
    if (Object.keys(ignored).length > 0)
      reply.class_css_not_kept = { note: CLASS_CSS_NOTE, properties: ignored }
    if (written.decoded) reply.note = ESCAPED_HTML_NOTE
    if (placeholders.missing.length > 0) reply.missing_components = placeholders.missing
    return reply
  }
})
