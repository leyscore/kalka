import { isEqual, pick } from 'es-toolkit'

import type { SceneNode } from '@kalka/scene-graph'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges,
  type ResizeSnapshot
} from '@kalka/scene-graph/resize'

import type { EditorContext } from '#core/editor/types'
import { viewCenter } from '#core/editor/viewport/center'

import type { CreateShape } from './draw-path'

export interface FramePresetDimensions {
  name: string
  width: number
  height: number
}

/** The fields that decide a frame's size, by itself or through the auto layout around it. */
const SIZE_FIELDS = [
  'width',
  'height',
  'primaryAxisSizing',
  'counterAxisSizing',
  'layoutGrow',
  'layoutAlignSelf'
] as const satisfies readonly (keyof SceneNode)[]
type FrameSize = Pick<SceneNode, (typeof SIZE_FIELDS)[number]>

type LayerSnapshots = ReadonlyMap<string, ResizeSnapshot>

export function createFramePresetActions(ctx: EditorContext, createShape: CreateShape) {
  /** Makes a frame of the preset's size in the middle of the view and selects it, as one step. */
  function createFrameFromPreset({ name, width, height }: FramePresetDimensions): string {
    const center = viewCenter(ctx)
    const before = [...ctx.state.selectedIds]
    const select = (ids: readonly string[]) => () => ctx.setSelectedIds(new Set(ids))
    const id = ctx.undo.runBatch('Create frame', () => {
      const x = center.x - width / 2
      const y = center.y - height / 2
      const frameId = createShape('FRAME', x, y, width, height, undefined, name)
      ctx.undo.execute({
        label: 'Select created frame',
        forward: select([frameId]),
        inverse: select(before)
      })
      return frameId
    })
    ctx.setActiveTool('SELECT')
    ctx.requestRender()
    return id
  }

  /** The frame at the preset's size, no longer hugging its layers or filling its parent. */
  function fixedSize(node: SceneNode, { width, height }: FramePresetDimensions): FrameSize {
    const parent = node.parentId ? ctx.graph.getNode(node.parentId) : undefined
    const inFlow =
      node.layoutPositioning !== 'ABSOLUTE' &&
      (parent?.layoutMode === 'HORIZONTAL' || parent?.layoutMode === 'VERTICAL')
    // A flex parent set to stretch its children stretches this one too unless it opts out.
    const stretched =
      node.layoutAlignSelf === 'STRETCH' ||
      (node.layoutAlignSelf === 'AUTO' && inFlow && parent.counterAxisAlign === 'STRETCH')
    return {
      width,
      height,
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'FIXED',
      layoutGrow: 0,
      layoutAlignSelf: stretched ? 'MIN' : node.layoutAlignSelf
    }
  }

  const layersOf = (id: string): LayerSnapshots =>
    collectResizeDescendants(ctx.graph, id) ?? new Map<string, ResizeSnapshot>()

  function write(id: string, size: FrameSize, layers: ReadonlyMap<string, Partial<SceneNode>>) {
    ctx.graph.updateNode(id, size)
    for (const [layerId, changes] of layers) {
      ctx.graph.updateNode(layerId, changes)
      if ('vectorNetwork' in changes) ctx.getRenderer()?.invalidateVectorPath(layerId)
    }
    ctx.runLayoutForNode(id)
  }

  /**
   * Resizes the frame with its layers following their constraints. What they follow is the
   * frame's size once laid out, so they are placed, laid out, then placed again.
   */
  function resize(id: string, from: FrameSize, to: FrameSize, layers: LayerSnapshots) {
    ctx.graph.updateNode(id, to)
    const constrained = () => computeConstrainedResizeChanges(ctx.graph, id, from, to, layers)
    for (const [layerId, changes] of constrained()) ctx.graph.updateNode(layerId, changes)
    ctx.runLayoutForNode(id)
    write(id, to, constrained())
  }

  function resizeFrameToPreset(id: string, preset: FramePresetDimensions) {
    const node = ctx.graph.getNode(id)
    if (node?.type !== 'FRAME') return
    const from = pick(node, SIZE_FIELDS)
    const to = fixedSize(node, preset)
    if (isEqual(from, to)) return

    const before = layersOf(id)
    resize(id, from, to, before)
    const after = layersOf(id)
    ctx.undo.push({
      label: 'Resize frame to preset',
      forward: () => resize(id, from, to, before),
      inverse: () => {
        resize(id, to, from, after)
        // Constraint math rounds and clamps, so only the captured snapshot can restore exactly.
        write(id, from, before)
      }
    })
    ctx.requestRender()
  }

  return { createFrameFromPreset, resizeFrameToPreset }
}
