import { effectiveFigmaRawNodeFields } from '#fig/source-metadata'

import type { SceneNode } from '@kalka/scene-graph'

import type { ExportSession, KiwiNodeChange } from './session'

/** A layer on its way to its record. Each topic (text, layout, shape...) fills in its part. */
export interface LayerDraft {
  session: ExportSession
  /** The writer's own copy of the layer, which collects the plugin data to write. */
  node: SceneNode
  record: KiwiNodeChange
  /** What the layer's file said of it and no edit has replaced. */
  saved: Readonly<Record<string, unknown>>
}

export function draftOf(session: ExportSession, source: SceneNode): LayerDraft {
  const node = session.copyToWrite(source)
  return { session, node, record: {}, saved: effectiveFigmaRawNodeFields(node) }
}
