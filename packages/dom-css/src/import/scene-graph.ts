import { SceneGraph, type SceneNode, parseShaderLayer, textLayerName } from '@kalka/scene-graph'
import {
  borderInset,
  clipsBackgroundToText,
  colorToFillFromCSS,
  firstCSSNumber,
  mergedStyle,
  writeLayerStyle,
  pickStyle,
  sizeInsideBorder
} from '@kalka/scene-graph/css-model'

import { shaderSettings } from '../export/tidy/attributes'
import type {
  DesignDocument,
  DesignElement,
  DesignNode,
  DesignStyleDeclaration,
  LayoutBox
} from '../types'
import { hasBoxStyle, isTextLikeElement, textContent } from './element-kinds'
import { applyHTMLElement, authoredLayerName } from './html-element'
import { readElementStyle, svgImageFill } from './image'
import {
  alignsAwayFromStart,
  inheritedTextStyle,
  isNotRendered,
  looseText,
  keepsAutoLayout,
  paintOrder,
  placeAtMeasure,
  rotationFromTransform,
  placementOf,
  type Placement
} from './measured'
import { growsAsFilled, isOutline } from './outline'
import { isPhrasingBlock, paintsBox, phrasingContent } from './phrasing'
import { tableGrid, type TableGrid } from './table'

export interface DesignDocumentToSceneGraphOptions {
  pageName?: string
  /** The artboard a measured page becomes; `Desktop` when left out. */
  artboardName?: string
  /**
   * Keep, as each layer's `style`, the inline CSS its author wrote that the layer's fields do not
   * give back as written, such as `width: 50%`, `padding: 1rem` or `transition`. On by default.
   */
  keepAuthoredCSS?: boolean
  /**
   * Build the measured page's artboard into this graph's page instead of a new graph, at `x`, `y`
   * there, `height` tall when given rather than as tall as its content.
   */
  into?: ArtboardTarget
}

/** Where an imported page's artboard goes in a graph that already exists. */
export interface ArtboardTarget {
  graph: SceneGraph
  pageId: string
  x?: number
  y?: number
  height?: number
}

export type { ImageSourceResolver } from './image'

/**
 * What CSS declarations change on a layer: the fields they set, and only those that differ, so
 * a partial update such as `{ "padding": "24px" }` leaves the rest of the layer as it was.
 */
export function cssToNodeChanges(
  graph: SceneGraph,
  node: SceneNode,
  declarations: DesignStyleDeclaration
): Partial<SceneNode> {
  const draft = structuredClone(node)
  readElementStyle(graph, draft, declarations)
  // The text mapping reads a missing font-style as upright; here it means "leave it".
  if (!('font-style' in declarations)) draft.italic = node.italic
  const changes: Partial<SceneNode> = {}
  for (const key of Object.keys(draft) as (keyof SceneNode)[]) {
    if (JSON.stringify(draft[key]) !== JSON.stringify(node[key]))
      Object.assign(changes, { [key]: draft[key] })
  }
  return changes
}

function createTextNode(
  graph: SceneGraph,
  parentId: string,
  text: string,
  style: DesignStyleDeclaration
) {
  const node = graph.createNode('TEXT', parentId, {
    // Named as a text typed in Kalka is, so editing it renames it the same way.
    name: textLayerName(text) || 'Text',
    text,
    width: Math.max(text.length * 8, 1),
    height: 20
  })
  readElementStyle(graph, node, style)
  return node
}

/**
 * Text that auto layout places keeps the size it was measured at: one line takes the width of its
 * words, and several keep the width they wrapped at, rounded up so the widest line still fits.
 */
function sizeFlowText(node: SceneNode, box: LayoutBox, words?: LayoutBox, aligned = false): void {
  const lineHeight = node.lineHeight ?? node.fontSize * 1.3
  node.height = box.height
  // A centered line in a box wider than its words keeps that box, not hugging its words.
  if (aligned && words && box.width > words.width + 2) {
    node.width = box.width
    node.textAutoResize = 'HEIGHT'
    return
  }
  if (box.height < lineHeight * 1.5) {
    node.width = Math.ceil(box.width) + 1
    node.textAutoResize = 'WIDTH_AND_HEIGHT'
    return
  }
  node.width = Math.ceil(box.width) + 1
  node.textAutoResize = 'HEIGHT'
}

/** The box an element's words take, from their measured lines; none when they were not measured. */
function textBounds(element: DesignElement): LayoutBox | undefined {
  const boxes: LayoutBox[] = []
  const visit = (nodes: readonly DesignNode[]) => {
    for (const node of nodes) {
      if (node.type === 'text') {
        if (node.layoutBox && node.text.trim()) boxes.push(node.layoutBox)
      } else visit(node.children)
    }
  }
  visit(element.children)
  if (boxes.length === 0) return undefined
  const top = Math.min(...boxes.map((box) => box.y))
  const left = Math.min(...boxes.map((box) => box.x))
  return {
    x: left,
    y: top,
    width: Math.max(...boxes.map((box) => box.x + box.width)) - left,
    height: Math.max(...boxes.map((box) => box.y + box.height)) - top
  }
}

/**
 * Measured words as the text layer draws them: a line height looser than the font's own leaves
 * room over and under the glyphs, which the measure does not count and the layer does.
 */
function lineBoxes(text: SceneNode, words: LayoutBox): LayoutBox {
  if (!text.lineHeight) return words
  // A last line shorter than its line height is still one; glyphs a little taller are not two.
  const lines = Math.ceil(words.height / text.lineHeight - 0.1)
  const leading = Math.max(0, lines * text.lineHeight - words.height)
  return { ...words, y: words.y - leading / 2, height: words.height + leading }
}

/** A text element's box; an inline one's is only as tall as its glyphs, as its words' is. */
function textElementBox(
  text: SceneNode,
  element: DesignElement,
  style: DesignStyleDeclaration
): LayoutBox | undefined {
  const box = element.layoutBox
  return box && pickStyle(style, 'display') === 'inline' ? lineBoxes(text, box) : box
}

/** Places the words of a box that paints itself where the browser drew them in it. */
function placeLabel(
  frame: SceneNode,
  label: SceneNode,
  box: LayoutBox,
  style: DesignStyleDeclaration,
  words: LayoutBox | undefined
): void {
  const left = firstCSSNumber(style, 'padding-left') ?? 0
  const right = firstCSSNumber(style, 'padding-right') ?? 0
  const top = firstCSSNumber(style, 'padding-top') ?? 0
  const bottom = firstCSSNumber(style, 'padding-bottom') ?? 0
  const lineHeight = label.lineHeight ?? label.fontSize * 1.3
  // Where the browser drew the words: a button taller than its line centers them.
  const drawn = words && lineBoxes(label, words)
  // One line (a badge, a button) keeps the width of its words, so slightly wider font metrics
  // cannot wrap its last word; a paragraph wraps where the browser wrapped it.
  const oneLine = (drawn?.height ?? box.height - top - bottom) < lineHeight * 1.5
  const width = Math.max(1, box.width - left - right)
  label.width = oneLine ? width : Math.ceil(width) + 1
  // Words the browser wrapped keep the width they wrapped at, in auto layout too.
  label.textAutoResize = oneLine ? 'WIDTH_AND_HEIGHT' : 'HEIGHT'
  label.x = left
  if (oneLine && drawn && frame.layoutMode === 'NONE') {
    // Centered or right-aligned words keep the line they align in; words the box centers, as a
    // grid's `place-items` does, stay where the browser drew them.
    if (alignsAwayFromStart(style) && width > drawn.width + 2) label.textAutoResize = 'HEIGHT'
    else label.x = drawn.x - box.x - borderInset(frame, 'left')
  }
  if (drawn) label.height = drawn.height
  label.y = drawn && frame.layoutMode === 'NONE' ? drawn.y - box.y - borderInset(frame, 'top') : top
}

/** A block of text and inline elements as one text layer, inside its box when it paints one. */
function createPhrasingNode(
  graph: SceneGraph,
  parentId: string,
  element: DesignElement,
  style: DesignStyleDeclaration,
  placement?: Placement
): SceneNode {
  const { text, styleRuns } = phrasingContent(element)
  if (!paintsBox(style)) {
    const node = createTextNode(graph, parentId, text, style)
    const box = textElementBox(node, element, style)
    node.style = { ...element.inlineStyle }
    node.styleRuns = styleRuns
    node.textAutoResize = 'HEIGHT'
    applyHTMLElement(node, element)
    if (placement?.byMeasure && box) placeAtMeasure(node, box, placement)
    else if (box) sizeFlowText(node, box, textBounds(element), alignsAwayFromStart(style))
    return node
  }
  const frame = createFrameNode(graph, parentId, element, style, placement)
  const label = createTextNode(graph, frame.id, text, inheritedTextStyle(style))
  label.styleRuns = styleRuns
  const box = element.layoutBox
  if (box) placeLabel(frame, label, box, style, textBounds(element))
  return frame
}

function createFrameNode(
  graph: SceneGraph,
  parentId: string,
  element: DesignElement,
  style: DesignStyleDeclaration,
  placement?: Placement
): SceneNode {
  const shaderJSON = shaderSettings(element.attrs)
  const node = graph.createNode('FRAME', parentId, {
    name: element.attrs.id || element.attrs.class || element.tagName,
    clipsContent: false,
    // An exported shader layer comes back as one; its gradient was only the stand-in.
    shader: shaderJSON ? parseShaderLayer(shaderJSON) : null
  })
  readElementStyle(graph, node, style, { element })
  node.style = { ...element.inlineStyle }
  applyHTMLElement(node, element)
  if (pickStyle(style, 'visibility') === 'hidden') node.visible = false
  if (node.shader) {
    // The gradient written for the shader stands in for it; the shader is the layer's paint.
    graph.updateNode(node.id, {
      fills: node.fills.filter((fill) => !fill.type.startsWith('GRADIENT'))
    })
  }
  if (!keepsAutoLayout(node, element)) node.layoutMode = 'NONE'
  if (element.layoutBox) {
    // The computed width and height leave padding and borders out under content-box sizing,
    // the browser default; the measured box is the size the layer draws at.
    node.width = Math.max(element.layoutBox.width, 0.01)
    node.height = Math.max(element.layoutBox.height, 0.01)
  }
  if (placement?.byMeasure && element.layoutBox) placeAtMeasure(node, element.layoutBox, placement)
  const rotation = element.layoutBox
    ? rotationFromTransform(pickStyle(style, 'transform'), pickStyle(style, 'rotate'))
    : null
  if (rotation !== null) {
    node.rotation = rotation
    // A transform leaves an element's space in the flow as it was, where auto layout would grow
    // it to the turned box and push its siblings away.
    if (placement && !placement.byMeasure) node.style.margin = '0'
  }
  return node
}

/** CSS that paints an element's background, which `lowerOverlappedBackgrounds` moves. */
const BACKGROUND_PROPERTY = /^(background|border-radius|border-(top|bottom)-(left|right)-radius)/

function isPositioned(node: DesignNode): boolean {
  if (node.type === 'text') return false
  const position = pickStyle(mergedStyle(node), 'position')
  return position !== undefined && position !== 'static'
}

/** A positioned box that paints over blocks: one with a negative z-index paints under them. */
function paintsOverBlocks(node: DesignNode): boolean {
  if (node.type === 'text' || !isPositioned(node)) return false
  const zIndex = Number.parseInt(pickStyle(mergedStyle(node), 'z-index') ?? '', 10)
  return !(zIndex < 0)
}

function overlaps(a: LayoutBox, b: LayoutBox): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

/**
 * CSS paints a block's background under every positioned box beside it, wherever the block
 * comes, and its positioned content over them. A layer is one depth, so a block whose
 * background a positioned sibling before it overlaps, such as a sheet pulled up over a hero by
 * a negative margin, gets its background as a layer of its own under that sibling.
 */
function lowerOverlappedBackgrounds(
  graph: SceneGraph,
  parent: SceneNode,
  placed: ReadonlyArray<[DesignNode, SceneNode]>
): void {
  for (const [index, [child, layer]] of placed.entries()) {
    if (child.type !== 'element' || isPositioned(child) || !child.layoutBox) continue
    const box = child.layoutBox
    const below = placed
      .slice(0, index)
      .find(
        ([sibling]) =>
          sibling.type === 'element' &&
          paintsOverBlocks(sibling) &&
          !!sibling.layoutBox &&
          overlaps(sibling.layoutBox, box)
      )
    const background = Object.entries(layer.style).filter(([property]) =>
      BACKGROUND_PROPERTY.test(property)
    )
    if (!below || layer.type !== 'FRAME' || (layer.fills.length === 0 && background.length === 0))
      continue
    const backdrop = graph.createNode('FRAME', parent.id, {
      name: `${layer.name} background`,
      x: layer.x,
      y: layer.y,
      width: layer.width,
      height: layer.height,
      fills: layer.fills,
      cornerRadius: layer.cornerRadius,
      topLeftRadius: layer.topLeftRadius,
      topRightRadius: layer.topRightRadius,
      bottomRightRadius: layer.bottomRightRadius,
      bottomLeftRadius: layer.bottomLeftRadius,
      independentCorners: layer.independentCorners,
      style: Object.fromEntries(background)
    })
    graph.reorderChild(backdrop.id, parent.id, parent.childIds.indexOf(below[1].id))
    layer.fills = []
    layer.style = Object.fromEntries(
      Object.entries(layer.style).filter(([property]) => !BACKGROUND_PROPERTY.test(property))
    )
  }
}

/** A layer for an element, hidden when the element is: the frame, or the text it became. */
function createElementNode(
  graph: SceneGraph,
  parentId: string,
  element: DesignElement,
  placement?: Placement
): SceneNode {
  const node = createElementLayer(graph, parentId, element, placement)
  if (pickStyle(mergedStyle(element), 'visibility') === 'hidden') node.visible = false
  return node
}

function createElementLayer(
  graph: SceneGraph,
  parentId: string,
  element: DesignElement,
  placement?: Placement
): SceneNode {
  const style = mergedStyle(element)
  if (element.drawnSVG) {
    // An inline SVG keeps its drawing as an image; its shapes are not boxes of their own.
    const svg = createFrameNode(graph, parentId, element, style, placement)
    svg.name = authoredLayerName(element) ?? (element.attrs['aria-label'] || 'svg')
    svg.fills = [svgImageFill(graph, element.drawnSVG)]
    return svg
  }
  // A measured paragraph, link or heading with inline markup is one text layer.
  if (element.layoutBox && isPhrasingBlock(element))
    return createPhrasingNode(graph, parentId, element, style, placement)
  if (
    isTextLikeElement(element) &&
    !hasBoxStyle(style) &&
    element.children.every((child) => child.type === 'text')
  ) {
    const text = createTextNode(graph, parentId, textContent(element), style)
    text.style = { ...element.inlineStyle }
    applyHTMLElement(text, element)
    const box = textElementBox(text, element, style)
    if (placement?.byMeasure && box) placeAtMeasure(text, box, placement)
    else if (box) sizeFlowText(text, box)
    return text
  }

  const table = tableGrid(element)
  if (table) return createTableNode(graph, parentId, element, style, table, placement)

  return createContainerNode(graph, parentId, element, style, placement)
}

/** A frame with a layer for each of an element's children. */
function createContainerNode(
  graph: SceneGraph,
  parentId: string,
  element: DesignElement,
  style: DesignStyleDeclaration,
  placement?: Placement
): SceneNode {
  const outline = isOutline(element)
  const node = createFrameNode(
    graph,
    parentId,
    element,
    outline ? { ...style, display: 'flex', 'flex-direction': 'column' } : style,
    placement
  )
  if (growsAsFilled(element, graph.getNode(parentId))) {
    if (node.layoutMode === 'VERTICAL') node.primaryAxisSizing = 'HUG'
    if (node.layoutMode === 'HORIZONTAL') node.counterAxisSizing = 'HUG'
  }
  // An element with `display: contents` has no box: the browser lays its children out against
  // the box around it, so they are placed from there and not from the page's corner.
  const childrenBox =
    pickStyle(style, 'display') === 'contents' ? placement?.parentBox : element.layoutBox
  const placed: Array<[DesignNode, SceneNode]> = []
  for (const child of paintOrder(element.children, node.layoutMode !== 'NONE')) {
    const layer = createDesignNode(
      graph,
      node.id,
      child,
      style,
      placementOf(node, childrenBox, child)
    )
    if (layer && outline) layer.layoutAlignSelf = 'STRETCH'
    if (layer) placed.push([child, layer])
  }
  if (node.layoutMode === 'NONE') lowerOverlappedBackgrounds(graph, node, placed)
  return node
}

/** A table as a grid that hugs its cells, each cell a row that hugs its content (`./table`). */
function createTableNode(
  graph: SceneGraph,
  parentId: string,
  element: DesignElement,
  style: DesignStyleDeclaration,
  table: TableGrid,
  placement?: Placement
): SceneNode {
  const node = createFrameNode(graph, parentId, element, style, placement)
  const auto = () => ({ sizing: 'AUTO' as const, value: 0 })
  Object.assign(node, {
    layoutMode: 'GRID',
    gridTemplateColumns: Array.from({ length: table.columns }, auto),
    gridTemplateRows: Array.from({ length: table.rows }, auto),
    gridColumnGap: table.gap.column,
    gridRowGap: table.gap.row,
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG'
  } satisfies Partial<SceneNode>)
  for (const cell of table.cells) {
    const layer = createDesignNode(graph, node.id, cell.element, style, {
      parentBox: element.layoutBox ?? { x: 0, y: 0, width: 0, height: 0 },
      byMeasure: false
    })
    if (!layer) continue
    Object.assign(layer, {
      gridPosition: {
        column: cell.column,
        row: cell.row,
        columnSpan: cell.columnSpan,
        rowSpan: cell.rowSpan
      },
      // A cell fills its track both ways, so a column is as wide as its widest cell.
      layoutGrow: 1,
      layoutAlignSelf: 'STRETCH',
      primaryAxisSizing: 'HUG',
      counterAxisSizing: 'HUG'
    } satisfies Partial<SceneNode>)
  }
  return node
}

/** The width of a line in a box that stacks its children; none where it places them in a row. */
function lineBox(
  graph: SceneGraph,
  parentId: string,
  style: DesignStyleDeclaration,
  placement: Placement | undefined
): number | undefined {
  if (!placement || graph.getNode(parentId)?.layoutMode !== 'VERTICAL') return undefined
  const padding =
    (firstCSSNumber(style, 'padding-left') ?? 0) + (firstCSSNumber(style, 'padding-right') ?? 0)
  return placement.parentBox.width - padding
}

function createDesignNode(
  graph: SceneGraph,
  parentId: string,
  node: DesignNode,
  inheritedStyle: DesignStyleDeclaration = {},
  placement?: Placement
): SceneNode | null {
  if (isNotRendered(node)) return null
  if (node.type === 'text') {
    if (node.text.trim().length === 0) return null
    // Loose text takes the type of the element around it, not that element's box.
    const text = createTextNode(
      graph,
      parentId,
      looseText(node.text, inheritedStyle),
      inheritedTextStyle(inheritedStyle)
    )
    const drawn = node.layoutBox && lineBoxes(text, node.layoutBox)
    if (drawn) {
      // Its measured size, not a guess from its length, also where auto layout places it.
      // Text the browser wrapped keeps its width and wraps there; one line hugs its words.
      const lineHeight = text.lineHeight ?? text.fontSize * 1.3
      text.textAutoResize = drawn.height < lineHeight * 1.5 ? 'WIDTH_AND_HEIGHT' : 'HEIGHT'
      text.width = Math.ceil(drawn.width) + 1
      text.height = drawn.height
      const line = placement?.byMeasure
        ? undefined
        : lineBox(graph, parentId, inheritedStyle, placement)
      // Loose text among stacked blocks is a line as wide as they are: centered, it keeps that
      // width, or it would hug its words and sit at the start.
      if (line && line > drawn.width + 2 && alignsAwayFromStart(inheritedStyle)) {
        text.width = line
        text.textAutoResize = 'HEIGHT'
      }
    }
    if (placement?.byMeasure && drawn) placeAtMeasure(text, drawn, placement)
    // Text that began mid-line, after an inline box, starts its first line there again.
    if (node.firstLineIndent)
      text.style = {
        ...text.style,
        'text-indent': `${Math.round(node.firstLineIndent * 100) / 100}px`
      }
    return text
  }

  const layer = createElementNode(graph, parentId, node, placement)
  if (isVisuallyHidden(node)) layer.visible = false
  return layer
}

/**
 * Text for screen readers only: a box of a pixel or less with its content clipped away. It
 * stays in the design, hidden, as the page keeps it.
 */
function isVisuallyHidden(element: DesignElement): boolean {
  const box = element.layoutBox
  if (!box || box.width > 1 || box.height > 1) return false
  const style = mergedStyle(element)
  const clip = pickStyle(style, 'clip')?.replace(/\s+/g, '')
  const clipPath = pickStyle(style, 'clip-path')?.replace(/\s+/g, '')
  return (
    clip === 'rect(0000)' ||
    clip === 'rect(0,0,0,0)' ||
    clip === 'rect(0px,0px,0px,0px)' ||
    clipPath === 'inset(50%)' ||
    pickStyle(style, 'overflow') === 'hidden'
  )
}

const sameValue = (a: string, b: string | undefined) =>
  a.trim().toLowerCase() === b?.trim().toLowerCase()

/** What places a layer; where its parent places it by its coordinates, those are its place. */
const PLACEMENT_PROPERTIES = new Set(['position', 'left', 'top', 'right', 'bottom', 'inset'])

/**
 * A limit a placed box takes from the box it is placed in. On the page that box can be an
 * ancestor further up; here it is the parent layer, so the share would be of another size.
 */
const SIZE_LIMIT = /^(min|max)-(width|height)$/
const sharesContainer = (property: string, value: string) =>
  SIZE_LIMIT.test(property) && value.includes('%')

/**
 * Whether a placed box's share of a size is not of the box it is placed in, inside its border: on
 * the page it was one of the space inside padding, of a grid's cell or of an ancestor.
 */
function isShareOfElsewhere(
  node: SceneNode,
  parent: SceneNode,
  property: string,
  value: string
): property is 'width' | 'height' {
  if ((property !== 'width' && property !== 'height') || !value.includes('%')) return false
  const share = /^([\d.]+)%$/.exec(value.trim())
  if (!share || parent.type === 'CANVAS') return false
  const size = (Number.parseFloat(share[1] ?? '') / 100) * sizeInsideBorder(parent, property)
  return Math.abs(size - node[property]) > 1
}

/**
 * Of the CSS an import noted as the layer's author wrote it, what the layer's fields do not
 * give back as written: the rest the fields hold already.
 */
function authoredOverrides(graph: SceneGraph, node: SceneNode): DesignStyleDeclaration {
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  const written = writeLayerStyle(node, { parent, css: (_field, literal) => literal })
  const kept: DesignStyleDeclaration = {}
  // An authored `position: relative` kept over the placement would offset the layer from where
  // the page put it by its own coordinates, again on every layout.
  const placed = written.position === 'absolute'
  // The `background` shorthand resets the clip the fields write for text filled by its background.
  const clippedToText = clipsBackgroundToText(written)
  for (const [property, value] of Object.entries(node.style)) {
    if (placed && PLACEMENT_PROPERTIES.has(property)) continue
    if (placed && sharesContainer(property, value)) continue
    // Sized by its insets on the page, it is placed by its corner here and keeps that size.
    if (placed && (property === 'width' || property === 'height') && value === 'auto') continue
    if (placed && parent && isShareOfElsewhere(node, parent, property, value)) {
      // A layer that hugs its content, such as a table, has no size of its own to keep.
      if (!(property in written)) kept[property] = `${node[property]}px`
      continue
    }
    if (clippedToText && property === 'background') continue
    // One width written over a border on some sides only would draw the sides that have none.
    if (node.independentStrokeWeights && property === 'border-width') continue
    if (!sameValue(value, written[property])) kept[property] = value
  }
  return kept
}

function fitPageToChildren(page: SceneNode, graph: SceneGraph): void {
  const children = graph.getChildren(page.id)
  if (children.length === 0) return
  page.width = Math.max(...children.map((child) => child.x + child.width))
  page.height = Math.max(...children.map((child) => child.y + child.height))
}

/** The page an import builds on: the target's, or the first page of a new graph. */
function importPage(graph: SceneGraph, options: DesignDocumentToSceneGraphOptions): SceneNode {
  const into = options.into
  if (into) {
    const page = graph.getNode(into.pageId)
    if (!page) throw new Error(`Page "${into.pageId}" not found`)
    return page
  }
  const page = graph.getPages().find((node) => node.type === 'CANVAS') ?? graph.addPage('DesignDOM')
  page.name = options.pageName ?? 'DesignDOM'
  return page
}

function createDesignNodes(
  graph: SceneGraph,
  page: SceneNode,
  document: DesignDocument,
  options: DesignDocumentToSceneGraphOptions
): void {
  const viewport = document.viewport
  if (!viewport) {
    for (const child of document.children) {
      const layer = createDesignNode(graph, page.id, child)
      // Pinned to any of its frame's edges, it goes where that put it.
      if (layer?.layoutPositioning === 'ABSOLUTE' && child.type === 'element' && child.layoutBox) {
        layer.x = child.layoutBox.x
        layer.y = child.layoutBox.y
      }
    }
    return
  }
  const into = options.into
  // A measured page becomes one artboard of the width it was rendered at.
  const artboard = graph.createNode('FRAME', page.id, {
    name: options.artboardName ?? 'Desktop',
    x: into?.x ?? 0,
    y: into?.y ?? 0,
    width: viewport.width,
    height: into?.height ?? Math.ceil(viewport.height),
    clipsContent: true
  })
  const background = colorToFillFromCSS(pickStyle(viewport.bodyStyle, 'background-color'))
  artboard.fills = background.length > 0 ? background : colorToFillFromCSS('#ffffff')
  const placement: Placement = {
    parentBox: { x: 0, y: 0, width: viewport.width, height: viewport.height },
    byMeasure: true
  }
  for (const child of document.children)
    createDesignNode(graph, artboard.id, child, viewport.bodyStyle, placement)
}

export function designDocumentToSceneGraph(
  document: DesignDocument,
  options: DesignDocumentToSceneGraphOptions = {}
): SceneGraph {
  const graph = options.into?.graph ?? new SceneGraph()
  const page = importPage(graph, options)

  const created = new Set<string>()
  const stopTracking = graph.onNodeEvents({ created: (node) => created.add(node.id) })
  try {
    createDesignNodes(graph, page, document, options)
  } finally {
    stopTracking()
  }

  if (!options.into) fitPageToChildren(page, graph)
  for (const id of created) {
    const node = graph.getNode(id)
    if (node) node.style = options.keepAuthoredCSS === false ? {} : authoredOverrides(graph, node)
  }
  return graph
}

export type { DesignDocumentToSceneGraphOptions as ToSceneGraphOptions }
