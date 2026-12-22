import * as v from 'valibot'

import type { RenderResult } from '@kalka/design-jsx'
import {
  cssClassKind,
  findCSSClass,
  setCSSClass,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import {
  finishRenderPlacement,
  HTML_PAGE_WIDTH,
  inheritedTextStyle,
  resolveRenderPlacement
} from '#core/design-jsx/placement'
import {
  cssClassFromDeclarations,
  documentClassSheet,
  inferredClassKind,
  rememberClassCSS
} from '#core/tools/html/class-css'
import { recordDesignStyle, styleComment, type DesignStyle } from '#core/tools/html/design-style'
import { ESCAPED_HTML_NOTE, unescapedHTML } from '#core/tools/html/escaped'
import { instancePlaceholders, swapInstancePlaceholders } from '#core/tools/html/instances'
import { insertIndexInput, toolNumber } from '#core/tools/input'
import { defineTool } from '#core/tools/schema'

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

/** The text of the `<style>` elements of written HTML. */
function styleSheets(html: string): string {
  return [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((match) => match[1]).join('\n')
}

/** The declarations of the `html` and `body` rules of written HTML's style sheets. */
function bodyDeclarations(html: string): string {
  const rules = styleSheets(html).matchAll(
    /(?:^|[}\s])((?:html|body)(?:\s*,\s*(?:html|body))*)\s*\{([^}]*)\}/g
  )
  return [...rules].map((rule) => rule[2].trim().replace(/;?$/, ';').replaceAll('"', "'")).join('')
}

/**
 * Several elements written onto a page follow one another, as in a browser's body and in the
 * preview drawn while they stream, so they become one frame laid out like that body.
 */
function asOnePage(html: string): string {
  return `<div style="width:${HTML_PAGE_WIDTH}px;${bodyDeclarations(html)}">${html}</div>`
}

/**
 * Keeps the class rules of written HTML as document classes, so the layers that name them share
 * one style, also in HTML written later; a class the document already has is left as it is. A
 * class no written layer uses yet takes the kind its declarations style.
 */
async function registerClasses(
  graph: SceneGraph,
  html: string,
  written: readonly SceneNode[]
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
    const made = await cssClassFromDeclarations(rule.name, kind, rule.declarations)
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
  execution: { kind: 'async', mutation: 'document' },
  input: v.strictObject({
    html: v.pipe(
      v.string(),
      v.minLength(1),
      v.description('HTML to write, optionally with <style>')
    ),
    parent_id: v.optional(v.pipe(v.string(), v.description('Frame or page to write into'))),
    replace_id: v.optional(
      v.pipe(
        v.string(),
        v.description(
          'Layer to replace, by id, or by name for an empty placeholder; the new layers take its place'
        )
      )
    ),
    insert_index: insertIndexInput,
    x: v.optional(toolNumber(v.pipe(v.number(), v.description('X position of the first layer')))),
    y: v.optional(toolNumber(v.pipe(v.number(), v.description('Y position of the first layer'))))
  }),
  execute: async (figma, args) => {
    const [{ htmlToSceneGraph }, { resolveHTMLImageReferences }] = await Promise.all([
      import('@kalka/dom-css'),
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
    const parent = graph.getNode(placement.parentId)
    const container =
      parent && parent.type !== 'CANVAS'
        ? {
            width: parent.width,
            height: parent.height,
            style: inheritedTextStyle(graph, parent.id)
          }
        : undefined
    const importHTML = async (source: string) => {
      const imported = await htmlToSceneGraph(
        classSheet ? `<style>${classSheet}</style>${source}` : source,
        { pageName: 'HTML', compute: { container } }
      )
      return {
        imported,
        roots: imported.getPages().flatMap((page) => imported.getChildren(page.id))
      }
    }
    let { imported, roots } = await importHTML(html)
    if (roots.length === 0) return { error: 'The HTML has no visible elements' }
    const wrapped = placement.parentId === placement.pageId && roots.length > 1
    if (wrapped) ({ imported, roots } = await importHTML(asOnePage(html)))
    for (const [hash, bytes] of imported.images) graph.images.set(hash, bytes)
    const results: RenderResult[] = roots.map((root, index) => {
      const created = copySubtree(imported, root, graph, placement.parentId)
      if (wrapped) graph.updateNode(created.id, { name: 'Page' })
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
      results.flatMap((result) => graph.getNode(result.id) ?? [])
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
