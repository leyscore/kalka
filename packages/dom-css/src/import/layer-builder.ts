import {
  parseShaderLayer,
  textLayerName,
  WRITTEN_ELEMENT_ATTR,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'
import { borderInset, firstCSSNumber, mergedStyle, pickStyle } from '@kalka/scene-graph/css-model'

import { shaderSettings } from '../export/tidy/attributes'
import type { DesignElement, DesignNode, DesignStyleDeclaration, DesignText } from '../types'
import { lowerBackgrounds } from './backgrounds'
import { hasBoxStyle, isTextLikeElement, textContent } from './element-kinds'
import { applyHTMLElement, authoredLayerName } from './html-element'
import { readElementStyle, svgImageFill } from './image'
import {
  alignsAwayFromStart,
  inheritedTextStyle,
  isNotRendered,
  keepsAutoLayout,
  looseText,
  paintOrder,
  placeAtMeasure,
  placeInFlow,
  placementOf,
  rotationFromTransform,
  type Placement
} from './measured'
import { growsAsFilled, isOutline } from './outline'
import { isPhrasingBlock, paintsBox, phrasingContent } from './phrasing'
import { tableGrid, type TableGrid } from './table'
import {
  isOneLine,
  lineBoxes,
  roomyWidth,
  sizeFlowText,
  textBounds,
  textElementBox
} from './text-box'
import { sizeUnmeasured } from './unmeasured'

/** An element on its way to being a layer, with its style merged and where its parent puts it. */
interface Pending {
  element: DesignElement
  style: DesignStyleDeclaration
  placement: Placement | undefined
}

/** The smallest size a layer has: with none at all it could not be found on the canvas. */
const SMALLEST = 0.01

const HUGS_CONTENT = {
  primaryAxisSizing: 'HUG',
  counterAxisSizing: 'HUG'
} satisfies Partial<SceneNode>

/** What pages clip an element down to nothing with, spaces left out. */
const NO_AREA = new Set(['rect(0000)', 'rect(0,0,0,0)', 'rect(0px,0px,0px,0px)'])

/**
 * Text kept for screen readers alone, by a box of a pixel at most that cuts its content off. The
 * page has it, so the design does too, out of sight.
 */
function isForScreenReaders(element: DesignElement): boolean {
  const { layoutBox: box } = element
  if (!box || box.width > 1 || box.height > 1) return false
  const style = mergedStyle(element)
  const written = (property: string) => pickStyle(style, property)?.replaceAll(/\s+/g, '') ?? ''
  return (
    NO_AREA.has(written('clip')) ||
    written('clip-path') === 'inset(50%)' ||
    pickStyle(style, 'overflow') === 'hidden'
  )
}

const isHidden = (style: DesignStyleDeclaration) => pickStyle(style, 'visibility') === 'hidden'

/** What to call an element's layer. */
const layerName = ({ attrs, tagName }: DesignElement) => attrs.id || attrs.class || tagName

/** Adds the layers of what SVG markup draws to the layer of the `<svg>`, at that layer's size. */
export type DrawingReader = (graph: SceneGraph, layerId: string, markup: string) => void

/**
 * Adds a design document's nodes to a graph as layers. Fields are written without events: nothing
 * else knows these layers yet, and there is one undo step for the whole import.
 */
export class LayerBuilder {
  readonly #graph: SceneGraph
  readonly #addDrawing: DrawingReader | undefined

  constructor(graph: SceneGraph, addDrawing?: DrawingReader) {
    this.#graph = graph
    this.#addDrawing = addDrawing
  }

  /**
   * Adds a node and all it holds under `parentId`. `around` is the style of the element it is in,
   * which loose text takes its type from. Null when the page draws nothing for it.
   */
  add(
    parentId: string,
    node: DesignNode,
    around: DesignStyleDeclaration = {},
    placement?: Placement
  ): Readonly<SceneNode> | null {
    if (isNotRendered(node)) return null
    if (node.type === 'text') {
      if (node.text.trim() === '') return null
      const words = this.#looseText(parentId, node, around, placement)
      if (node.isClosed) this.#graph.setNodeFieldsRaw(words.id, { visible: false })
      return this.#inFlow(words, node, placement)
    }
    const style = mergedStyle(node)
    const layer = this.#element(parentId, { element: node, style, placement })
    this.#inFlow(layer, node, placement)
    if (node.isClosed || isHidden(style) || isForScreenReaders(node))
      this.#graph.setNodeFieldsRaw(layer.id, { visible: false })
    return layer
  }

  #inFlow(
    layer: Readonly<SceneNode>,
    { layoutBox }: DesignNode,
    placement: Placement | undefined
  ): Readonly<SceneNode> {
    if (layoutBox && placement && !placement.byMeasure)
      this.#graph.editNodeRaw(layer.id, (draft) => placeInFlow(draft, layoutBox, placement))
    return layer
  }

  /** Picks what kind of layer an element makes. */
  #element(parentId: string, pending: Pending): Readonly<SceneNode> {
    const { element, style } = pending
    if (element.drawnSVG) return this.#drawing(parentId, pending, element.drawnSVG)
    if (element.layoutBox && isPhrasingBlock(element)) return this.#phrasing(parentId, pending)
    const plainText = element.children.every(({ type }) => type === 'text')
    if (plainText && isTextLikeElement(element) && !hasBoxStyle(style))
      return this.#plainText(parentId, pending)
    const table = tableGrid(element)
    return table ? this.#table(parentId, pending, table) : this.#box(parentId, pending)
  }

  #text(parentId: string, text: string, style: DesignStyleDeclaration): Readonly<SceneNode> {
    const graph = this.#graph
    const layer = graph.createNode('TEXT', parentId, {
      // The name typing it in Kalka gives, which editing the text then keeps up to date.
      name: textLayerName(text) || 'Text',
      text,
      // A guess until it is laid out or takes the size measured for it.
      width: Math.max(1, text.length * 8),
      height: 20
    })
    graph.editNodeRaw(layer.id, (draft) => readElementStyle(graph, draft, style))
    return layer
  }

  /** Words straight in a box, with no element of their own. */
  #looseText(
    parentId: string,
    { text, layoutBox, firstLineIndent }: DesignText,
    around: DesignStyleDeclaration,
    placement: Placement | undefined
  ): Readonly<SceneNode> {
    const layer = this.#text(parentId, looseText(text, around), inheritedTextStyle(around))
    this.#graph.editNodeRaw(layer.id, (draft) => {
      if (layoutBox) {
        const box = lineBoxes(draft, layoutBox)
        sizeFlowText(draft, box)
        // Stacked with blocks it is a line as wide as they are. Centered there, it needs that
        // width, or it would hug its words and sit at the start.
        const line = placement?.byMeasure ? 0 : this.#lineWidth(parentId, around, placement)
        if (line > box.width + 2 && alignsAwayFromStart(around)) {
          draft.width = line
          draft.textAutoResize = 'HEIGHT'
        }
        if (placement?.byMeasure) placeAtMeasure(draft, box, placement)
      }
      // It came after something on the same line, and has to start from there again.
      if (firstLineIndent) {
        const indent = Math.round(firstLineIndent * 100) / 100
        draft.style = { ...draft.style, 'text-indent': `${indent}px` }
      }
    })
    return layer
  }

  /** How wide a line is in a box that stacks its children, 0 in one that does not. */
  #lineWidth(
    parentId: string,
    style: DesignStyleDeclaration,
    placement: Placement | undefined
  ): number {
    if (!placement || this.#graph.getNode(parentId)?.layoutMode !== 'VERTICAL') return 0
    const left = firstCSSNumber(style, 'padding-left') ?? 0
    const right = firstCSSNumber(style, 'padding-right') ?? 0
    return placement.parentBox.width - (left + right)
  }

  /** What every text layer standing for an element has, whichever way its text was read. */
  #asElement(draft: SceneNode, { element, placement }: Pending, aligned?: boolean): void {
    const box = textElementBox(draft, element)
    draft.style = { ...element.inlineStyle }
    applyHTMLElement(draft, element)
    if (!box) return
    if (placement?.byMeasure) placeAtMeasure(draft, box, placement)
    else if (aligned === undefined) sizeFlowText(draft, box)
    else sizeFlowText(draft, box, { words: textBounds(element), aligned })
  }

  /** An element of a text kind with nothing but text in it. */
  #plainText(parentId: string, pending: Pending): Readonly<SceneNode> {
    const layer = this.#text(parentId, textContent(pending.element), pending.style)
    this.#graph.editNodeRaw(layer.id, (draft) => this.#asElement(draft, pending))
    return layer
  }

  /**
   * A paragraph, a heading or a link with inline elements in it, as one text with style runs. If
   * it also paints a box, that is a frame around the text.
   */
  #phrasing(parentId: string, pending: Pending): Readonly<SceneNode> {
    const { element, style } = pending
    const { text, styleRuns } = phrasingContent(element)
    if (!paintsBox(style)) {
      const layer = this.#text(parentId, text, style)
      this.#graph.editNodeRaw(layer.id, (draft) => {
        draft.styleRuns = styleRuns
        draft.textAutoResize = 'HEIGHT'
        this.#asElement(draft, pending, alignsAwayFromStart(style))
      })
      return layer
    }
    const frame = this.#frame(parentId, pending)
    const label = this.#text(frame.id, text, inheritedTextStyle(style))
    this.#graph.editNodeRaw(label.id, (draft) => {
      draft.styleRuns = styleRuns
      this.#fitLabel(draft, pending, frame)
    })
    return frame
  }

  /** Sizes and places the text of a painted box where the browser drew it. */
  #fitLabel(label: SceneNode, { element, style }: Pending, frame: Readonly<SceneNode>): void {
    const box = element.layoutBox
    if (!box) return
    const padding = (side: string) => firstCSSNumber(style, `padding-${side}`) ?? 0
    const [top, right, bottom, left] = ['top', 'right', 'bottom', 'left'].map(padding)
    const drawn = textBounds(element)
    const words = drawn && lineBoxes(label, drawn)
    const width = Math.max(1, box.width - left - right)
    // The line of a badge or a button is as wide as its words, whatever the font's metrics here,
    // while a paragraph goes on wrapping where it did.
    const oneLine = isOneLine(label, words?.height ?? box.height - top - bottom)
    label.width = oneLine ? width : roomyWidth(width)
    label.textAutoResize = oneLine ? 'WIDTH_AND_HEIGHT' : 'HEIGHT'
    label.x = left + borderInset(frame, 'left')
    label.y = top + borderInset(frame, 'top')
    if (!words) return
    label.height = words.height
    if (frame.layoutMode !== 'NONE') return
    // A button taller than its line centers it, so its padding does not say where the words are.
    label.y = words.y - box.y
    if (!oneLine) return
    // Centered or right-aligned words keep the line they align in; words the box centers, as a
    // grid's `place-items` does, stay where the browser drew them.
    if (alignsAwayFromStart(style) && width > words.width + 2) label.textAutoResize = 'HEIGHT'
    else label.x = words.x - box.x
  }

  /** A frame with the look, size and place of an element, and nothing in it yet. */
  #frame(parentId: string, pending: Pending): Readonly<SceneNode> {
    const { element, style, placement } = pending
    const graph = this.#graph
    const shader = shaderSettings(element.attrs)
    const layer = graph.createNode('FRAME', parentId, {
      name: layerName(element),
      clipsContent: false,
      shader: shader ? parseShaderLayer(shader) : null
    })
    graph.editNodeRaw(layer.id, (draft) => {
      readElementStyle(graph, draft, style, { element })
      draft.style = { ...element.inlineStyle }
      applyHTMLElement(draft, element)
      if (isHidden(style)) draft.visible = false
      // An export writes a gradient where a page cannot run the shader, which is back now.
      if (draft.shader) draft.fills = draft.fills.filter(({ type }) => !type.startsWith('GRADIENT'))
      if (!keepsAutoLayout(draft, element)) draft.layoutMode = 'NONE'
      const box = element.layoutBox
      if (!box) {
        sizeUnmeasured(draft, pending, graph.getNode(parentId))
        return
      }
      // Computed sizes leave out padding and borders, unless the page asks for `border-box`.
      draft.width = Math.max(box.width, SMALLEST)
      draft.height = Math.max(box.height, SMALLEST)
      if (placement?.byMeasure) placeAtMeasure(draft, box, placement)
      const turned = rotationFromTransform(
        pickStyle(style, 'transform'),
        pickStyle(style, 'rotate')
      )
      if (turned === null) return
      draft.rotation = turned
      // A transform leaves an element's space in the flow as it was, where auto layout would grow
      // it to the turned box and push its siblings away.
      if (placement && !placement.byMeasure) draft.style.margin = '0'
    })
    return layer
  }

  /**
   * An inline SVG: a frame with a layer for each of its shapes in a page that knows its elements,
   * and one picture of it anywhere else, or when none of it can be a layer.
   */
  #drawing(parentId: string, pending: Pending, markup: string): Readonly<SceneNode> {
    const graph = this.#graph
    const { element } = pending
    const layer = this.#frame(parentId, pending)
    graph.setNodeFieldsRaw(layer.id, {
      name: authoredLayerName(element) ?? (element.attrs['aria-label'] || 'svg'),
      layoutMode: 'NONE'
    })
    if (WRITTEN_ELEMENT_ATTR in element.attrs) this.#addDrawing?.(graph, layer.id, markup)
    if (graph.getChildren(layer.id).length === 0)
      graph.setNodeFieldsRaw(layer.id, { fills: [svgImageFill(graph, markup)] })
    return layer
  }

  /** The frame of a box with content: one still to be filled grows with what goes in it. */
  #container(parentId: string, pending: Pending, outline: boolean): Readonly<SceneNode> {
    const { element, style } = pending
    const layer = this.#frame(parentId, {
      ...pending,
      style: outline ? { ...style, display: 'flex', 'flex-direction': 'column' } : style
    })
    if (growsAsFilled(element, this.#graph.getNode(parentId))) {
      if (layer.layoutMode === 'VERTICAL')
        this.#graph.setNodeFieldsRaw(layer.id, { primaryAxisSizing: 'HUG' })
      if (layer.layoutMode === 'HORIZONTAL')
        this.#graph.setNodeFieldsRaw(layer.id, { counterAxisSizing: 'HUG' })
    }
    return layer
  }

  #box(parentId: string, pending: Pending): Readonly<SceneNode> {
    const { element, style, placement } = pending
    const outline = isOutline(element)
    const layer = this.#container(parentId, pending, outline)
    // With `display: contents` it has no box, and its children are laid out in the one around it.
    const inside =
      pickStyle(style, 'display') === 'contents' ? placement?.parentBox : element.layoutBox
    const free = layer.layoutMode === 'NONE'
    const placed: Array<readonly [DesignNode, Readonly<SceneNode>]> = []
    for (const child of paintOrder(element.children, !free)) {
      const added = this.add(layer.id, child, style, placementOf(layer, inside, child))
      if (!added) continue
      if (outline) this.#graph.setNodeFieldsRaw(added.id, { layoutAlignSelf: 'STRETCH' })
      placed.push([child, added])
    }
    if (free) lowerBackgrounds(this.#graph, layer, placed)
    return layer
  }

  /** A table, as a grid of cells that hug what is in them (`./table`). */
  #table(parentId: string, pending: Pending, table: TableGrid): Readonly<SceneNode> {
    const graph = this.#graph
    const layer = this.#frame(parentId, pending)
    graph.setNodeFieldsRaw(layer.id, {
      ...HUGS_CONTENT,
      layoutMode: 'GRID',
      gridTemplateColumns: table.columns,
      gridTemplateRows: table.rows,
      gridColumnGap: table.gap.column,
      gridRowGap: table.gap.row
    })
    const parentBox = pending.element.layoutBox ?? { x: 0, y: 0, width: 0, height: 0 }
    for (const { element, column, row, columnSpan, rowSpan } of table.cells) {
      const cell = this.add(layer.id, element, pending.style, { parentBox, byMeasure: false })
      if (!cell) continue
      graph.setNodeFieldsRaw(cell.id, {
        ...HUGS_CONTENT,
        gridPosition: { column, row, columnSpan, rowSpan },
        // Filling its track makes every cell of a column as wide as the widest.
        layoutGrow: 1,
        layoutAlignSelf: 'STRETCH'
      })
    }
    return layer
  }
}
