import type { SceneGraph } from '../index'
import { layoutSizingInParent } from '../layout-sizing'
import type { SceneNode } from '../types'
import { responsiveArtboards } from './index'

/** Text at least this large is a heading, which a narrower breakpoint sets smaller. */
const HEADING_FONT_SIZE = 32
/** The smallest a heading gets on a narrower breakpoint. */
const MIN_HEADING_FONT_SIZE = 28
/** The smallest padding an artboard's sides shrink to on a narrower breakpoint. */
const MIN_ARTBOARD_PADDING = 16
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
  if (node.letterSpacingUnit === 'PIXELS') changes.letterSpacing = round2(node.letterSpacing * scale)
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
 * placing a heading and what marks it, such as a selection drawn around a word. Its layers keep
 * their places relative to one another, so the composition shrinks as a whole; a label in it
 * shrinks by the square root of that, so it stays legible.
 */
function fitLockup(fit: Fit, frame: SceneNode): void {
  if (frame.type === 'TEXT' || frame.layoutMode !== 'NONE') return
  if (frame.fills.some((fill) => fill.visible)) return
  const scales = fit.graph.getChildren(frame.id).map((child) => headingScale(fit, child))
  const scale = Math.min(1, ...scales)
  if (scale >= 1) return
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
  resize(frame, null, scale)
  if (frame.parentId) fit.grow.add(frame.parentId)
}

/** A text that no longer fits on one line wraps instead. */
function wrapText(node: SceneNode): Partial<SceneNode> {
  return node.type === 'TEXT' && node.textAutoResize === 'WIDTH_AND_HEIGHT'
    ? { textAutoResize: 'HEIGHT' }
    : {}
}

/** Fits a column's children: one wider than the column fills it instead. */
function fitColumn(fit: Fit, column: SceneNode, flow: SceneNode[], inner: number): void {
  for (const child of flow) {
    let width =
      layoutSizingInParent(column, child, 'HORIZONTAL') === 'FILL' ? inner : fitWidth(fit, child)
    if (width > inner + TOLERANCE) {
      fitUpdate(fit, child, { layoutAlignSelf: 'STRETCH', ...wrapText(child) })
      width = inner
    }
    fit.widths.set(child.id, width)
    fitChildren(fit, child.id, width, true)
  }
}

/**
 * Fits a row's children. A row that no longer fits wraps; cards of one width, which read as a
 * grid, share each line in as many columns as fit at no less than `MIN_CARD_SHARE` of their
 * width, and any child wider than the row fills it.
 */
function fitRow(fit: Fit, row: SceneNode, flow: SceneNode[], inner: number): void {
  const gap = row.itemSpacing
  const fills = (child: SceneNode) =>
    layoutSizingInParent(row, child, 'HORIZONTAL') === 'FILL'
  const own = (child: SceneNode) => (fills(child) ? (child.minWidth ?? 0) : fitWidth(fit, child))
  const total = flow.reduce((sum, child) => sum + own(child), 0) + gap * (flow.length - 1)
  const fitsAlready = row.layoutWrap === 'WRAP' || total <= inner + TOLERANCE
  if (!fitsAlready) {
    fitUpdate(fit, row, {
      layoutWrap: 'WRAP',
      counterAxisSpacing: row.counterAxisSpacing > 0 ? row.counterAxisSpacing : gap
    })
    fit.grow.add(row.id)
  }
  const first = flow[0]
  const grid =
    !fitsAlready &&
    flow.length > 1 &&
    flow.every(
      (child) =>
        child.type !== 'TEXT' && !fills(child) && Math.abs(own(child) - own(first)) < 1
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
      ? Math.max(0, inner - (total - filling.reduce((sum, c) => sum + own(c), 0))) /
        filling.length
      : 0
  for (const child of flow) {
    let width = fills(child) ? Math.max(share, child.minWidth ?? 0) : fitWidth(fit, child)
    if (column !== undefined) {
      fitUpdate(fit, child, { layoutGrow: 1, minWidth: column })
      width = column
    } else if (width > inner + TOLERANCE) {
      fitUpdate(fit, child, { layoutGrow: 1, minWidth: Math.floor(inner), ...wrapText(child) })
      width = inner
    }
    fit.widths.set(child.id, Math.min(width, inner))
    fitChildren(fit, child.id, Math.min(width, inner), true)
  }
}

/**
 * Fits the children of a layer `width` wide. Only auto layout reflows: a layer placed freely, by
 * its parent or by absolute position, keeps its place and size, and so do the headings in it.
 */
function fitChildren(fit: Fit, nodeId: string, width: number, inFlow: boolean): void {
  const node = fit.graph.getNode(nodeId)
  if (!node || node.type === 'TEXT') return
  const children = fit.graph.getChildren(node.id).filter((child) => child.visible)
  const flows = inFlow && isStack(node)
  const flow = flows ? children.filter((child) => child.layoutPositioning !== 'ABSOLUTE') : []
  for (const child of children)
    if (!flow.includes(child)) fitChildren(fit, child.id, child.width, false)
  if (flow.length === 0) return
  for (const child of flow) {
    fitHeading(fit, child)
    fitLockup(fit, child)
  }
  const inner = Math.max(0, width - node.paddingLeft - node.paddingRight)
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
 * the artboard's padding shrinks with the width, headings get smaller, a layer wider than its
 * column fills it, a row that overflows wraps, its cards sharing each line, and the frames around
 * grow to what they hold. What already fits is left alone, so a fluid design keeps following the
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
    grow: new Set()
  }
  const pad = (value: number) =>
    Math.max(Math.min(value, MIN_ARTBOARD_PADDING), Math.round(value * fit.ratio))
  if (isStack(root))
    graph.updateNode(root.id, {
      paddingTop: pad(root.paddingTop),
      paddingRight: pad(root.paddingRight),
      paddingBottom: pad(root.paddingBottom),
      paddingLeft: pad(root.paddingLeft)
    })
  fitChildren(fit, root.id, root.width, true)
  growToContent(fit, root)
}
