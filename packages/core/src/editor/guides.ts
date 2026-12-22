import { uniq } from 'es-toolkit/array'

import type { SceneNode } from '@kalka/scene-graph'
import type { CanvasGuide } from '@kalka/scene-graph/guides'

import type { EditorContext } from './types'

/** Pages have guides, and so do frames and main components. */
const GUIDED_TYPES: ReadonlySet<SceneNode['type']> = new Set(['CANVAS', 'FRAME', 'COMPONENT'])

/** The guides a page or frame has before and after an edit. */
interface GuideEdit {
  ownerId: string
  before: readonly CanvasGuide[]
  after: readonly CanvasGuide[]
}

export function createGuideActions(ctx: EditorContext) {
  function guidesOf(ownerId: string): readonly CanvasGuide[] | null {
    const node = ctx.graph.getNode(ownerId)
    return node && GUIDED_TYPES.has(node.type) ? structuredClone(node.guides) : null
  }

  function write(ownerId: string, guides: readonly CanvasGuide[]) {
    const node = ctx.graph.getNode(ownerId)
    if (!node) return
    ctx.graph.updateNode(ownerId, { guides: structuredClone([...guides]) })
    const editedFields = uniq([...node.source.editedFields, 'guides'])
    ctx.graph.setNodeFieldsRaw(ownerId, { source: { ...node.source, editedFields } })
    ctx.emitEditorEvent('guides:changed', ownerId, structuredClone(guides))
    ctx.requestRender()
  }

  /** Makes the edits as one undo step. */
  function edit(label: string, ...edits: GuideEdit[]) {
    const forward = () => {
      for (const { ownerId, after } of edits) write(ownerId, after)
    }
    const inverse = () => {
      for (const { ownerId, before } of edits) write(ownerId, before)
    }
    forward()
    ctx.undo.push({ label, forward, inverse })
  }

  function addGuide(ownerId: string, axis: CanvasGuide['axis'], position: number): string | null {
    const before = guidesOf(ownerId)
    if (!before || !Number.isFinite(position)) return null
    const id = `guide:${crypto.randomUUID()}`
    edit('Add guide', { ownerId, before, after: [...before, { id, axis, position }] })
    return id
  }

  function moveGuide(ownerId: string, guideId: string, position: number): boolean {
    const before = guidesOf(ownerId)
    const guide = before?.find(({ id }) => id === guideId)
    if (!before || !guide || !Number.isFinite(position) || guide.position === position) return false
    const after = before.map((other) => (other === guide ? { ...guide, position } : other))
    edit('Move guide', { ownerId, before, after })
    return true
  }

  function removeGuide(ownerId: string, guideId: string): boolean {
    const before = guidesOf(ownerId)
    if (!before?.some(({ id }) => id === guideId)) return false
    edit('Remove guide', { ownerId, before, after: before.filter(({ id }) => id !== guideId) })
    return true
  }

  /** Moves a guide dragged from the page over a frame, or the other way, to its new owner. */
  function transferGuide(
    fromOwnerId: string,
    toOwnerId: string,
    guideId: string,
    position: number
  ): boolean {
    const left = guidesOf(fromOwnerId)
    const joined = guidesOf(toOwnerId)
    const guide = left?.find(({ id }) => id === guideId)
    if (!left || !joined || !guide || !Number.isFinite(position)) return false
    edit(
      'Move guide to frame',
      { ownerId: fromOwnerId, before: left, after: left.filter(({ id }) => id !== guideId) },
      { ownerId: toOwnerId, before: joined, after: [...joined, { ...guide, position }] }
    )
    return true
  }

  return { addGuide, moveGuide, removeGuide, transferGuide }
}
