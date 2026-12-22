import {
  KALKA_PLUGIN_DATA,
  type FigmaLayoutMetadata,
  type SceneGraph,
  type SceneNode,
  LayerSizing
} from '@kalka/scene-graph'

import { keepPluginData } from '../plugin-export'
import type { LayerDraft } from './draft'
import { writtenAlignment } from './saved'

/** Where a record keeps each auto-layout field of a layer. */
const STACK_FIELDS = {
  layoutMode: 'stackMode',
  itemSpacing: 'stackSpacing',
  counterAxisSpacing: 'stackCounterSpacing',
  layoutWrap: 'stackWrap',
  counterAxisAlignContent: 'stackCounterAlignContent',
  paddingTop: 'stackVerticalPadding',
  paddingRight: 'stackPaddingRight',
  paddingBottom: 'stackPaddingBottom',
  paddingLeft: 'stackHorizontalPadding',
  primaryAxisSizing: 'stackPrimarySizing',
  counterAxisSizing: 'stackCounterSizing',
  primaryAxisAlign: 'stackPrimaryAlignItems',
  counterAxisAlign: 'stackCounterAlignItems',
  strokesIncludedInLayout: 'bordersTakeSpace',
  itemReverseZIndex: 'stackReverseZIndex',
  layoutPositioning: 'stackPositioning',
  layoutGrow: 'stackChildPrimaryGrow',
  layoutAlignSelf: 'stackChildAlignSelf'
} as const satisfies Partial<Record<keyof SceneNode, string>>

type StackField = keyof typeof STACK_FIELDS

/** The fields of every auto-layout frame, whatever their value. */
const FRAME_FIELDS: StackField[] = [
  'layoutMode',
  'itemSpacing',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'primaryAxisSizing',
  'counterAxisSizing',
  'primaryAxisAlign',
  'counterAxisAlign',
  'strokesIncludedInLayout'
]

const OWN_SIZING = ['stackPrimarySizing', 'stackCounterSizing'] as const
export type OwnSizingField = (typeof OWN_SIZING)[number]

/** Fields whose edits decide whether a frame's own sizing still goes with how it fills. */
const FILL_FIELDS = new Set<string>([
  'layoutMode',
  'primaryAxisSizing',
  'counterAxisSizing',
  'layoutGrow',
  'layoutAlignSelf',
  'layoutPositioning'
] satisfies StackField[])

/** The modes and sizings a record may hold; anything else its file had is left out. */
const MODES = new Set<unknown>(['HORIZONTAL', 'VERTICAL', 'NONE'])
const SIZINGS = new Set<unknown>(['FIXED', 'RESIZE_TO_FIT', 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE'])

/**
 * How Figma's own frames say they hug. The older `RESIZE_TO_FIT` does not count the children
 * stretched across the frame: a row hugging a stretched column shrank to its other layers.
 */
export const HUG = 'RESIZE_TO_FIT_WITH_IMPLICIT_SIZE'

function stackValue(node: SceneNode, field: StackField): unknown {
  const value = node[field]
  // A grid's mode is written with its tracks.
  if (field === 'layoutMode') return MODES.has(value) ? value : undefined
  if (field === 'primaryAxisSizing' || field === 'counterAxisSizing')
    return value === 'HUG' ? HUG : 'FIXED'
  return writtenAlignment(STACK_FIELDS[field], value)
}

/**
 * Whether a frame fills its parent along the axis one of its own sizing fields governs. Figma
 * keeps that axis fixed in the frame's own sizing: hugging there wins over the fill, and shrinks
 * a filled row or button to its content.
 */
export function fillsOwnSizingAxis(
  graph: SceneGraph,
  node: SceneNode,
  field: OwnSizingField
): boolean {
  const { layoutMode } = node
  if (layoutMode !== 'HORIZONTAL' && layoutMode !== 'VERTICAL') return false
  const across = layoutMode === 'HORIZONTAL' ? 'VERTICAL' : 'HORIZONTAL'
  return (
    LayerSizing.of(graph, node).on(field === 'stackPrimarySizing' ? layoutMode : across) === 'FILL'
  )
}

/** Figma stretches children one by one, where Kalka's frames can stretch all of theirs. */
function isStretchedByParent({ session, node }: LayerDraft): boolean {
  if (!node.parentId || node.layoutAlignSelf !== 'AUTO') return false
  if (node.layoutPositioning === 'ABSOLUTE') return false
  const parent = session.graph.getNode(node.parentId)
  const isRowOrColumn = parent?.layoutMode === 'HORIZONTAL' || parent?.layoutMode === 'VERTICAL'
  return isRowOrColumn && parent.counterAxisAlign === 'STRETCH'
}

function writeSizeLimits({ node, record }: LayerDraft): void {
  const { minWidth, minHeight, maxWidth, maxHeight } = node
  if (minWidth !== null || minHeight !== null)
    record.minSize = { value: { x: minWidth ?? 0, y: minHeight ?? 0 } }
  if (maxWidth !== null || maxHeight !== null)
    record.maxSize = { value: { x: maxWidth ?? Infinity, y: maxHeight ?? Infinity } }
}

/** The layout fields of a layer Figma never saw, without those at their defaults. */
function newLayout({ node }: LayerDraft): StackField[] {
  const fields = node.layoutMode === 'NONE' ? [] : [...FRAME_FIELDS]
  if (node.layoutMode !== 'NONE') {
    if (node.layoutWrap === 'WRAP') fields.push('layoutWrap')
    if (node.counterAxisSpacing > 0) fields.push('counterAxisSpacing')
    if (node.counterAxisAlignContent !== 'AUTO') fields.push('counterAxisAlignContent')
  }
  if (node.itemReverseZIndex) fields.push('itemReverseZIndex')
  if (node.layoutPositioning === 'ABSOLUTE') fields.push('layoutPositioning')
  if (node.layoutGrow > 0) fields.push('layoutGrow')
  if (node.layoutAlignSelf !== 'AUTO') fields.push('layoutAlignSelf')
  // What is placed freely in a frame starts inside its border too.
  if (node.strokesIncludedInLayout && !fields.includes('strokesIncludedInLayout'))
    fields.push('strokesIncludedInLayout')
  return fields
}

/**
 * A right or bottom padding, which files leave out where it equals the one across from it or the
 * one of all sides.
 */
function trailingPadding(
  saved: number | undefined,
  leading: number | undefined,
  all: number | undefined,
  current: number
): number | undefined {
  return saved ?? (current === (leading ?? all ?? current) ? undefined : current)
}

/** The layout fields a layer's file held, those it left out included. */
function savedLayout(layout: FigmaLayoutMetadata, node: SceneNode): Record<string, unknown> {
  const { stackPadding, stackHorizontalPadding, stackVerticalPadding } = layout
  const written: Record<string, unknown> = {
    stackMode: MODES.has(layout.stackMode) ? layout.stackMode : undefined,
    stackSpacing: layout.stackSpacing,
    stackCounterSpacing: layout.stackCounterSpacing,
    stackPadding,
    stackHorizontalPadding,
    stackVerticalPadding,
    stackPaddingRight: trailingPadding(
      layout.stackPaddingRight,
      stackHorizontalPadding,
      stackPadding,
      node.paddingRight
    ),
    stackPaddingBottom: trailingPadding(
      layout.stackPaddingBottom,
      stackVerticalPadding,
      stackPadding,
      node.paddingBottom
    ),
    stackWrap: layout.stackWrap,
    stackPositioning: layout.stackPositioning,
    stackChildPrimaryGrow: layout.stackChildPrimaryGrow,
    stackChildAlignSelf: layout.stackChildAlignSelf,
    bordersTakeSpace: layout.bordersTakeSpace
  }
  for (const field of [
    'stackJustify',
    'stackPrimaryAlignItems',
    'stackCounterAlign',
    'stackCounterAlignItems'
  ] as const)
    written[field] = writtenAlignment(field, layout[field])
  for (const field of OWN_SIZING) if (SIZINGS.has(layout[field])) written[field] = layout[field]
  if (layout.stackReverseZIndex) written.stackReverseZIndex = true
  return written
}

export function writeLayout(draft: LayerDraft): void {
  const { session, node, record } = draft
  const { source } = node
  const edited = new Set(source.editedFields)
  if (!source.id || (source.fig.layout && edited.has('layoutDirection')))
    keepPluginData(node, KALKA_PLUGIN_DATA.layoutDirection, node.layoutDirection)
  writeSizeLimits(draft)

  const { layout } = source.fig
  if (layout) Object.assign(record, savedLayout(layout, node))
  if (isStretchedByParent(draft)) record.stackChildAlignSelf = 'STRETCH'
  const current = layout
    ? (Object.keys(STACK_FIELDS) as StackField[]).filter((field) => edited.has(field))
    : newLayout(draft)
  for (const field of current)
    Object.assign(record, { [STACK_FIELDS[field]]: stackValue(node, field) })

  // Figma's own files have hugging layers that fill: those are left as they are until edited.
  if (layout && !source.editedFields.some((field) => FILL_FIELDS.has(field))) return
  for (const field of OWN_SIZING)
    if (fillsOwnSizingAxis(session.graph, node, field)) record[field] = 'FIXED'
}
