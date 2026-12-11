import { omit } from 'es-toolkit'

import type { SceneGraph } from '../index'
import { layoutSizingInParent } from '../layout-sizing'
import type { SceneNode } from '../types'
import { responsiveArtboards, responsiveParent } from './index'

/** Text at least this large is a heading, which a narrower breakpoint sets smaller. */
const HEADING_FONT_SIZE = 32
/** The smallest a heading gets on a narrower breakpoint. */
const MIN_HEADING_FONT_SIZE = 28
/** The smallest a frame's padding shrinks to on a narrower breakpoint. */
const MIN_SIDE_PADDING = 16
/** How narrow a card in a wrapped row may get, as a share of its width, before a column goes. */
const MIN_CARD_SHARE = 0.7
/** Half a pixel of rounding, which never makes a row overflow. */
const TOLERANCE = 0.5

interface Fit {
  graph: SceneGraph
  /** The breakpoint's width over the next wider artboard's. */
  ratio: number
  /** What layers will measure once laid out, where a fit changed it. */
  widths: Map<string, number>
  /** The frames holding what a fit changed, which then grow to hold it. */
  grow: Set<string>
  /** Lockups scaled as a whole, whose layers keep their free places. */
  lockups: Set<string>
}

const isStack = (node: SceneNode) =>
  node.layoutMode === 'HORIZONTAL' || node.layoutMode === 'VERTICAL'

function fitUpdate(fit: Fit, node: SceneNode, changes: Partial<SceneNode>): void {
  fit.graph.updateNode(node.id, changes)
  if (node.parentId) fit.grow.add(node.parentId)
}

const fitWidth = (fit: Fit, node: SceneNode) => fit.widths.get(node.id) ?? node.width
const round2 = (value: number) => Math.round(value * 100) / 100

/** The size a heading gets at the fit's width, by the square root of the width ratio. */
function headingScale(fit: Fit, node: SceneNode): number {
  if (node.type !== 'TEXT' || node.fontSize < HEADING_FONT_SIZE) return 1
  const size = Math.round(
    Math.max(node.fontSize * Math.sqrt(fit.ratio), Math.min(node.fontSize, MIN_HEADING_FONT_SIZE))
  )
  return Math.min(1, size / node.fontSize)
}

/** A text's type set `scale` times as large, its spacing in pixels with it. */
function scaledType(node: SceneNode, scale: number): Partial<SceneNode> {
  const changes: Partial<SceneNode> = { fontSize: Math.round(node.fontSize * scale) }
  if (node.lineHeightUnit === 'PIXELS' && node.lineHeight !== null)
    changes.lineHeight = round2(node.lineHeight * scale)
  if (node.letterSpacingUnit === 'PIXELS')
    changes.letterSpacing = round2(node.letterSpacing * scale)
  if (node.styleRuns.some((run) => run.style.fontSize !== undefined))
    changes.styleRuns = node.styleRuns.map((run) =>
      run.style.fontSize === undefined
        ? run
        : { ...run, style: { ...run.style, fontSize: Math.round(run.style.fontSize * scale) } }
    )
  return changes
}

/**
 * Sets a heading in the flow smaller, as sites do on narrower screens. One of a set width
 * narrows with its type, so its lines break where they did.
 */
function fitHeading(fit: Fit, node: SceneNode): void {
  const scale = headingScale(fit, node)
  if (scale >= 1) return
  const width = fitWidth(fit, node) * scale
  const changes = scaledType(node, scale)
  if (node.textAutoResize !== 'WIDTH_AND_HEIGHT') changes.width = round2(width)
  fit.widths.set(node.id, width)
  fitUpdate(fit, node, changes)
}

/** Whether a layer holds text other than a heading, which a lockup shrinks less. */
function holdsSmallText(fit: Fit, node: SceneNode): boolean {
  if (node.type === 'TEXT') return node.fontSize < HEADING_FONT_SIZE
  return fit.graph.getChildren(node.id).some((child) => holdsSmallText(fit, child))
}

/**
 * Scales a lockup with the heading it frames: a frame in the flow without fills or auto layout,
 * overlapping a heading and what marks it, such as a selection drawn around a word, or the words of
 * a heading set apart. Its layers keep their places relative to one another, so the composition
 * shrinks as a whole, as much as the heading or enough to fit the column; a label in it shrinks
 * by the square root of that, so it stays legible.
 */
function fitLockup(fit: Fit, frame: SceneNode, inner: number): void {
  if (frame.type === 'TEXT' || frame.layoutMode !== 'NONE') return
  if (frame.fills.some((fill) => fill.visible)) return
  if (arrangement(placedLayers(fit, frame)) !== 'free') return
  const scales = fit.graph.getChildren(frame.id).map((child) => headingScale(fit, child))
  if (scales.every((scale) => scale >= 1)) return
  // Smaller still where the heading's size leaves it wider than the column.
  const scale = Math.min(1, inner / fitWidth(fit, frame), ...scales)
  const resize = (node: SceneNode, placeScale: number | null, ownScale: number) => {
    const changes: Partial<SceneNode> = {
      width: round2(node.width * ownScale),
      height: round2(node.height * ownScale)
    }
    if (placeScale !== null)
      Object.assign(changes, { x: round2(node.x * placeScale), y: round2(node.y * placeScale) })
    if (node.type === 'TEXT') Object.assign(changes, scaledType(node, ownScale))
    fit.graph.updateNode(node.id, changes)
    for (const child of fit.graph.getChildren(node.id))
      resize(child, ownScale, holdsSmallText(fit, child) ? Math.sqrt(scale) : scale)
  }
  fit.widths.set(frame.id, fitWidth(fit, frame) * scale)
  fit.lockups.add(frame.id)
  resize(frame, null, scale)
  if (frame.parentId) fit.grow.add(frame.parentId)
}

/** A text that no longer fits on one line wraps instead. */
function wrapText(node: SceneNode): Partial<SceneNode> {
  return node.type === 'TEXT' && node.textAutoResize === 'WIDTH_AND_HEIGHT'
    ? { textAutoResize: 'HEIGHT' }
    : {}
}

/**
 * What a layer that now fills its column's width drops: a text's own width, and the side margins
 * an imported layer kept in its CSS, which would squeeze it on a narrower width.
 */
function stretched(node: SceneNode): Partial<SceneNode> {
  const changes = wrapText(node)
  if ('margin-left' in node.style || 'margin-right' in node.style)
    changes.style = omit(node.style, ['margin-left', 'margin-right'])
  return changes
}

/** Fits a column's children: one wider than the column fills it instead. */
function fitColumn(fit: Fit, column: SceneNode, flow: SceneNode[], inner: number): void {
  for (const child of flow) {
    let width =
      layoutSizingInParent(column, child, 'HORIZONTAL') === 'FILL' ? inner : fitWidth(fit, child)
    if (width > inner + TOLERANCE) {
      fitUpdate(fit, child, { layoutAlignSelf: 'STRETCH', ...stretched(child) })
      width = inner
    }
    fit.widths.set(child.id, width)
    fitChildren(fit, child.id, width, true)
  }
}

/** The height a layer takes of its own once its parent no longer sets it. */
function ownHeight(node: SceneNode): Partial<SceneNode> {
  if (node.type === 'TEXT') return {}
  if (!isStack(node)) return { height: node.height }
  return node.layoutMode === 'VERTICAL'
    ? { primaryAxisSizing: 'HUG' }
    : { counterAxisSizing: 'HUG' }
}

/**
 * Fits a row's children. A row that no longer fits wraps; cards of one width, which read as a
 * grid, share each line in as many columns as fit at no less than `MIN_CARD_SHARE` of their
 * width, and any child wider than the row fills it.
 */
function fitRow(fit: Fit, row: SceneNode, flow: SceneNode[], inner: number): void {
  const gap = row.itemSpacing
  const fills = (child: SceneNode) => layoutSizingInParent(row, child, 'HORIZONTAL') === 'FILL'
  const own = (child: SceneNode) => (fills(child) ? (child.minWidth ?? 0) : fitWidth(fit, child))
  const total = flow.reduce((sum, child) => sum + own(child), 0) + gap * (flow.length - 1)
  const breaks = total > inner + TOLERANCE
  const fitsAlready = row.layoutWrap === 'WRAP' || !breaks
  if (!fitsAlready) {
    fitUpdate(fit, row, {
      layoutWrap: 'WRAP',
      counterAxisSpacing: row.counterAxisSpacing > 0 ? row.counterAxisSpacing : gap
    })
    fit.grow.add(row.id)
  }
  // Lines that break are as tall as what they hold, so a layer that took the row's height takes
  // its content's instead, or keeps the height it had when it places its layers freely.
  if (breaks)
    for (const child of flow)
      if (layoutSizingInParent(row, child, 'VERTICAL') === 'FILL')
        fitUpdate(fit, child, { layoutAlignSelf: 'MIN', ...ownHeight(child) })
  const first = flow[0]
  const grid =
    !fitsAlready &&
    flow.length > 1 &&
    flow.every(
      (child) => child.type !== 'TEXT' && !fills(child) && Math.abs(own(child) - own(first)) < 1
    )
  let column: number | undefined
  if (grid) {
    const width = own(first)
    const columns = Math.min(
      flow.length,
      Math.max(1, Math.floor((inner + gap) / (width * MIN_CARD_SHARE + gap)))
    )
    column = Math.floor((inner - gap * (columns - 1)) / columns)
  }
  // Children that fill share what the others leave, as flexbox does.
  const filling = flow.filter(fills)
  const share =
    filling.length > 0
      ? Math.max(0, inner - (total - filling.reduce((sum, c) => sum + own(c), 0))) / filling.length
      : 0
  for (const child of flow) {
    let width = fills(child) ? Math.max(share, child.minWidth ?? 0) : fitWidth(fit, child)
    if (column !== undefined) {
      fitUpdate(fit, child, { layoutGrow: 1, minWidth: column })
      width = column
    } else if (width > inner + TOLERANCE) {
      // A text takes the row's width and wraps; a frame fills its own line.
      fitUpdate(
        fit,
        child,
        child.type === 'TEXT'
          ? { layoutGrow: 0, width: Math.floor(inner), textAutoResize: 'HEIGHT' }
          : { layoutGrow: 1, minWidth: Math.floor(inner) }
      )
      width = inner
    }
    fit.widths.set(child.id, Math.min(width, inner))
    fitChildren(fit, child.id, Math.min(width, inner), true)
  }
}

/** Side padding wider than this share of a frame shrinks with the page. */
const WIDE_PADDING_SHARE = 0.15

/** A frame's padding, when its sides take much of its width, shrinks with the width ratio. */
function shrinkPadding(fit: Fit, node: SceneNode, width: number): SceneNode {
  if (node.paddingLeft + node.paddingRight <= width * WIDE_PADDING_SHARE) return node
  const pad = (value: number) =>
    Math.max(Math.min(value, MIN_SIDE_PADDING), Math.round(value * fit.ratio))
  fit.graph.updateNode(node.id, {
    paddingTop: pad(node.paddingTop),
    paddingRight: pad(node.paddingRight),
    paddingBottom: pad(node.paddingBottom),
    paddingLeft: pad(node.paddingLeft)
  })
  return fit.graph.getNode(node.id) ?? node
}

const near = (a: number, b: number) => Math.abs(a - b) <= 1

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted.length === 0 ? 0 : sorted[Math.floor((sorted.length - 1) / 2)]
}

/** The layers a frame places itself, rather than pinning them over the rest. */
function placedLayers(fit: Fit, node: SceneNode): SceneNode[] {
  return fit.graph
    .getChildren(node.id)
    .filter((child) => child.visible && child.layoutPositioning !== 'ABSOLUTE')
}

type Arrangement = 'column' | 'row' | 'grid' | 'free'

/** Whether layers follow one another along an axis, in layer order, without overlapping. */
function follow(layers: SceneNode[], start: 'y' | 'x', size: 'height' | 'width'): boolean {
  return layers.every(
    (layer, index) =>
      index === 0 || layer[start] >= layers[index - 1][start] + layers[index - 1][size] - 1
  )
}

/** Layers in layer order cut into lines, a new line where a layer starts left of the last. */
function lines(layers: SceneNode[]): SceneNode[][] {
  const result: SceneNode[][] = []
  for (const layer of layers) {
    const line = result.at(-1)
    const previous = line?.at(-1)
    if (line && previous && layer.x >= previous.x + previous.width - 1) line.push(layer)
    else result.push([layer])
  }
  return result
}

/**
 * How a frame without auto layout places its layers: one under another in layer order, one
 * after another in a line, in lines one under another as a grid lays them out, or freely,
 * overlapping, as a composition does.
 */
function arrangement(layers: SceneNode[]): Arrangement {
  if (follow(layers, 'y', 'height')) return 'column'
  if (layers.length < 2) return 'free'
  if (follow(layers, 'x', 'width')) return 'row'
  const rows = lines(layers)
  const bottom = (row: SceneNode[]) => Math.max(...row.map((layer) => layer.y + layer.height))
  const top = (row: SceneNode[]) => Math.min(...row.map((layer) => layer.y))
  const stacked = rows.every((row, index) => index === 0 || top(row) >= bottom(rows[index - 1]) - 1)
  return rows.length > 1 && rows.some((row) => row.length > 1) && stacked ? 'grid' : 'free'
}

/**
 * Turns a frame without auto layout into a row where its layers already read as one: they sit
 * left to right in layer order without overlapping, as links in a menu do, or in lines one under
 * another, as a grid places them. The row then wraps like any other that no longer fits.
 */
function lineUpFreeFrame(fit: Fit, node: SceneNode, flow: SceneNode[]): SceneNode {
  const rows = lines(flow)
  const gapsBetween = (row: SceneNode[]) =>
    row.slice(1).map((child, index) => child.x - row[index].x - row[index].width)
  const rowGaps = rows
    .slice(1)
    .map(
      (row, index) =>
        Math.min(...row.map((child) => child.y)) -
        Math.max(...rows[index].map((child) => child.y + child.height))
    )
  const top = Math.min(...flow.map((child) => child.y))
  const centred = flow.every((child) => near(child.y + child.height / 2, node.height / 2))
  const changes: Partial<SceneNode> = {
    layoutMode: 'HORIZONTAL',
    itemSpacing: Math.max(0, Math.round(median(rows.flatMap(gapsBetween)))),
    paddingTop: centred ? 0 : Math.max(0, Math.round(top)),
    paddingBottom: 0,
    paddingLeft: Math.max(0, Math.round(flow[0].x)),
    paddingRight: 0,
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'HUG',
    primaryAxisAlign: 'MIN',
    counterAxisAlign: centred ? 'CENTER' : 'MIN'
  }
  // A grid's lines become wrapped lines of the row.
  if (rows.length > 1)
    Object.assign(changes, {
      layoutWrap: 'WRAP',
      counterAxisSpacing: Math.max(0, Math.round(median(rowGaps)))
    })
  fitUpdate(fit, node, changes)
  fit.grow.add(node.id)
  return fit.graph.getNode(node.id) ?? node
}

/**
 * Turns a frame without auto layout into a column where its layers already read as one, and one
 * of them no longer fits the width: they stack top to bottom in layer order without overlapping,
 * as a page imported from HTML lays its blocks out. Layers in a line become a row instead. Layers that span the frame between the
 * same margins fill the column, centred ones stay centred. A frame whose layers overlap is a
 * composition, which keeps its free placement.
 */
function stackFreeFrame(fit: Fit, node: SceneNode, width: number): SceneNode {
  if (node.type !== 'FRAME' || fit.lockups.has(node.id)) return node
  const flow = placedLayers(fit, node)
  if (flow.length === 0 || flow.some((child) => child.rotation !== 0)) return node
  const placed = arrangement(flow)
  if (placed === 'free') return node
  const overflows = flow.some((child) => child.x + fitWidth(fit, child) > width + TOLERANCE)
  if (!overflows) return node
  if (placed !== 'column') return lineUpFreeFrame(fit, node, flow)
  // Where the layers were placed: the wider artboard's frame, an artboard's own being narrowed.
  const frame = responsiveParent(fit.graph, node)?.width ?? node.width
  const bottom = (child: SceneNode) => child.y + child.height
  const left = Math.min(...flow.map((child) => child.x))
  const right = Math.min(...flow.map((child) => frame - child.x - child.width))
  const spans = flow.every(
    (child) => near(child.x, left) && near(child.x + child.width, frame - right)
  )
  const centred = flow.every((child) => near(child.x + child.width / 2, frame / 2))
  const last = flow[flow.length - 1]
  fitUpdate(fit, node, {
    layoutMode: 'VERTICAL',
    itemSpacing: Math.max(
      0,
      Math.round(median(flow.slice(1).map((child, index) => child.y - bottom(flow[index]))))
    ),
    paddingTop: Math.max(0, Math.round(flow[0].y)),
    paddingBottom: Math.max(0, Math.round(node.height - bottom(last))),
    paddingLeft: spans || !centred ? Math.max(0, Math.round(left)) : 0,
    paddingRight: spans ? Math.max(0, Math.round(right)) : 0,
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'FIXED',
    primaryAxisAlign: 'MIN',
    counterAxisAlign: centred && !spans ? 'CENTER' : 'MIN'
  })
  fit.grow.add(node.id)
  if (spans)
    for (const child of flow)
      fitUpdate(fit, child, { layoutAlignSelf: 'STRETCH', ...stretched(child) })
  return fit.graph.getNode(node.id) ?? node
}

/**
 * Fits the children of a layer `width` wide. Only auto layout reflows: a layer placed freely, by
 * its parent or by absolute position, keeps its place and size, and so do the headings in it.
 */
function fitChildren(fit: Fit, nodeId: string, width: number, inFlow: boolean): void {
  let node = fit.graph.getNode(nodeId)
  if (!node || node.type === 'TEXT') return
  if (inFlow && node.layoutMode === 'NONE') node = stackFreeFrame(fit, node, width)
  const children = fit.graph.getChildren(node.id).filter((child) => child.visible)
  const flows = inFlow && isStack(node)
  const flow = flows ? children.filter((child) => child.layoutPositioning !== 'ABSOLUTE') : []
  for (const child of children)
    if (!flow.includes(child)) fitChildren(fit, child.id, child.width, false)
  if (flow.length === 0) return
  node = shrinkPadding(fit, node, width)
  const inner = Math.max(0, width - node.paddingLeft - node.paddingRight)
  for (const child of flow) {
    fitHeading(fit, child)
    fitLockup(fit, child, inner)
  }
  const current = flow.flatMap((child) => fit.graph.getNode(child.id) ?? [])
  if (node.layoutMode === 'VERTICAL') fitColumn(fit, node, current, inner)
  else fitRow(fit, node, current, inner)
}

/** Frames holding what the fit changed grow to their content, up to the artboard. */
function growToContent(fit: Fit, root: SceneNode): void {
  const grown = new Set<string>()
  for (const id of fit.grow) {
    let node = fit.graph.getNode(id)
    while (node && !grown.has(node.id) && isStack(node)) {
      grown.add(node.id)
      const field = node.layoutMode === 'VERTICAL' ? 'primaryAxisSizing' : 'counterAxisSizing'
      if (node[field] === 'FIXED') fit.graph.updateNode(node.id, { [field]: 'HUG' })
      if (node.id === root.id || !node.parentId) break
      node = fit.graph.getNode(node.parentId)
    }
  }
}

/**
 * Fits a new breakpoint's design to its width, where the next wider artboard's would not fit:
 * wide padding shrinks with the width, headings get smaller, blocks placed freely one under
 * another become a column, a layer wider than its column fills it, a row that overflows wraps,
 * its cards sharing each line, and the frames around grow to what they hold. What already fits is left alone, so a fluid design keeps following the
 * wider one. Each change is the breakpoint's own value, which the designer can reset.
 */
export function fitBreakpoint(graph: SceneGraph, artboardId: string): void {
  const root = graph.getNode(artboardId)
  const primary = root?.responsiveSource ? graph.getNode(root.responsiveSource) : undefined
  if (!root || !primary) return
  const artboards = responsiveArtboards(graph, primary.id)
  const wider = artboards[artboards.findIndex((artboard) => artboard.id === root.id) - 1]
  if (!wider || wider.width <= root.width) return
  const fit: Fit = {
    graph,
    ratio: root.width / wider.width,
    widths: new Map(),
    grow: new Set(),
    lockups: new Set()
  }
  fitChildren(fit, root.id, root.width, true)
  growToContent(fit, root)
}
