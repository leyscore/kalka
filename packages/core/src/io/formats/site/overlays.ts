import type { OverlayOpener } from '@kalka/dom-css/export'
import type { PrototypeReaction, SceneGraph, SceneNode } from '@kalka/scene-graph'

import { freeSlug, slugOf } from './names'

/** The frames that open over the pages of a site, and the layers that open and close them. */
export interface SiteOverlays {
  /** By the layer's id, what it does to an overlay. */
  openers: Map<string, OverlayOpener>
  /** By the frame's id: the `id` of its element, and whether something in it closes it. */
  frames: Map<string, { id: string; closes: boolean }>
  /** By the frame's id, the overlays that something in it opens. */
  opens: Map<string, Set<string>>
}

const TRIGGERS: Partial<Record<PrototypeReaction['trigger']['type'], OverlayOpener['on']>> = {
  ON_CLICK: 'click',
  ON_PRESS: 'click',
  ON_HOVER: 'hover',
  MOUSE_ENTER: 'hover'
}

interface FoundReaction {
  layer: SceneNode
  /** The top-level frame it is in. */
  frameId: string
  reaction: PrototypeReaction
}

function* reactionsIn(graph: SceneGraph): Generator<FoundReaction> {
  for (const page of graph.getPages())
    for (const frame of graph.getChildren(page.id)) {
      // A page kept as its code has its own menus, and no layer of it is drawn.
      if (frame.written) continue
      for (const { node: layer } of graph.flattenTree(frame.id))
        for (const reaction of layer.reactions) yield { layer, frameId: frame.id, reaction }
    }
}

/** Reads what the prototype of a document opens over its screens. */
export function siteOverlays(graph: SceneGraph): SiteOverlays {
  const overlays: SiteOverlays = { openers: new Map(), frames: new Map(), opens: new Map() }
  const taken = new Set<string>()
  const found = [...reactionsIn(graph)]
  for (const { layer, frameId, reaction } of found) {
    const on = TRIGGERS[reaction.trigger.type]
    for (const action of reaction.actions) {
      if (!on || action.type !== 'NODE' || action.navigation !== 'OVERLAY') continue
      const target = action.destinationId ? graph.getNode(action.destinationId) : undefined
      if (!target) continue
      const known = overlays.frames.get(target.id)
      const id = known?.id ?? freeSlug(slugOf(target.name), taken)
      overlays.frames.set(target.id, known ?? { id, closes: false })
      overlays.opens.set(frameId, (overlays.opens.get(frameId) ?? new Set()).add(target.id))
      const isManual = target.overlayPositionType === 'MANUAL'
      overlays.openers.set(layer.id, {
        overlay: id,
        action: 'toggle',
        on,
        offset: isManual ? (action.overlayRelativePosition ?? 'below') : null
      })
    }
  }
  for (const { layer, frameId, reaction } of found) {
    const frame = overlays.frames.get(frameId)
    const closes = reaction.actions.some(({ type }) => type === 'CLOSE' || type === 'BACK')
    if (!frame || !closes || TRIGGERS[reaction.trigger.type] !== 'click') continue
    frame.closes = true
    if (!overlays.openers.has(layer.id))
      overlays.openers.set(layer.id, {
        overlay: frame.id,
        action: 'hide',
        on: 'click',
        offset: null
      })
  }
  return overlays
}

/** Every overlay a screen can open, with those that open from another. */
export function overlaysOf({ opens }: SiteOverlays, screenId: string): string[] {
  const reached = new Set<string>()
  const pending = [screenId]
  for (let id = pending.pop(); id; id = pending.pop())
    for (const overlay of opens.get(id) ?? []) {
      if (reached.has(overlay)) continue
      reached.add(overlay)
      pending.push(overlay)
    }
  return [...reached]
}
