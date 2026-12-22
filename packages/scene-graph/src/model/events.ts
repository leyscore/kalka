import type { CSSDeclarations, SceneNode } from './layer'

type LayerListener = (layer: SceneNode) => void
/** `previous` holds what the changed fields were before, for listeners that compare. */
type ChangeListener = (
  id: string,
  changes: Partial<SceneNode>,
  previous: Partial<SceneNode>
) => void

export interface SceneGraphEvents {
  'node:created': LayerListener
  /**
   * Layers of the document's file came in together, without a `node:created` for each:
   * `parentIds` are the layers they were added to that were there before.
   */
  'nodes:loaded': (ids: readonly string[], parentIds: readonly string[]) => void
  'node:updated': ChangeListener
  /** The same, for a change shown while a gesture lasts. */
  'node:previewUpdated': ChangeListener
  /**
   * CSS kept as written gave way to fields set after it, as part of the change being made. An
   * edit that records only its own fields can restore the CSS from this.
   */
  'node:styleGaveWay': (id: string, previous: CSSDeclarations) => void
  'node:deleted': (id: string, parentId: string | null) => void
  'node:reparented': (id: string, fromId: string | null, toId: string) => void
  /** A layer moved among its parent's children, `fromId` being the parent it had before. */
  'node:reordered': (id: string, parentId: string, index: number, fromId: string | null) => void
  /** A font the document carries was added, replaced or removed. */
  'fonts:changed': (family: string) => void
}

/** The event each handler of `onNodeEvents` hears. */
export const HANDLED_EVENTS = {
  created: 'node:created',
  loaded: 'nodes:loaded',
  updated: 'node:updated',
  previewUpdated: 'node:previewUpdated',
  styleGaveWay: 'node:styleGaveWay',
  deleted: 'node:deleted',
  reparented: 'node:reparented',
  reordered: 'node:reordered',
  fontsChanged: 'fonts:changed'
} as const satisfies Record<string, keyof SceneGraphEvents>

export type HandlerName = keyof typeof HANDLED_EVENTS

/** Without `loaded`, `created` is called for each layer loaded, which makes all their objects. */
export type SceneGraphEventHandlers = {
  [Name in HandlerName]?: SceneGraphEvents[(typeof HANDLED_EVENTS)[Name]]
}

/** Hears about nodes as an edit adds and changes them, synchronously and before each change. */
export interface NodeChangeObserver {
  /** A node is about to change and is still as it was. */
  before: LayerListener
  /** A node was just added. */
  created: LayerListener
  /** Layers were loaded together; without it, `created` is called for each. */
  loaded?: (ids: readonly string[]) => void
}
