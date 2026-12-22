import { omitBy } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import {
  claimSlotContent,
  fitEnclosingGroups,
  FITTED_CONTAINER_TYPES,
  recordInstanceOverride,
  slotScope,
  SIZE_FIELDS,
  TRANSFORM_FIELDS,
  type GroupFitOptions,
  type SceneGraph,
  type SceneNode
} from '@kalka/scene-graph'

import { assertNodeEditable } from '#core/editor/capabilities'
import { textAutoResizeChanges } from '#core/editor/text/auto-resize'

import { flushPendingLayout } from './pending-layout'
import type { FigmaNodeProxy } from './proxy'

/** What a node needs of the `figma` it belongs to. */
export interface NodeProxyHost {
  /** How groups and booleans refit; booleans size to their result when a renderer is attached. */
  readonly groupFitOptions: GroupFitOptions
  readonly currentPageId: string
  /** The one node of a layer, made on first use. */
  readonly wrapNode: (id: string) => FigmaNodeProxy
}

/** Figma's names for what a layer inside an instance always takes from its component. */
type FollowedProperty =
  | 'handle-mirroring'
  | 'is-mask'
  | 'mask-type'
  | 'relative-transform'
  | 'stack-counter-align-content'
  | 'vector-data'
  | 'vertical-constraint'

/** Where a Figma node keeps its `LayerHandle`, out of the sight of scripts. */
export const LAYER = Symbol('layer')

const BOUNDS_FIELDS: ReadonlySet<string> = new Set([...TRANSFORM_FIELDS, ...SIZE_FIELDS])

/**
 * The stored layer behind a Figma node. Every read finds the layer as it is now, and every edit
 * follows the rules Figma has for scripts: locked layers refuse it, instances keep it as an
 * override, and the groups around it refit.
 */
export class LayerHandle {
  constructor(
    readonly scene: SceneGraph,
    readonly id: string,
    readonly host: NodeProxyHost
  ) {}

  get node(): SceneNode {
    const node = this.scene.getNode(this.id)
    if (node) return node
    throw new Error(`Node ${this.id} has been removed`)
  }

  /** The layer once the edits made so far are laid out, for reads that depend on its place. */
  get laidOut(): SceneNode {
    flushPendingLayout(this.scene)
    return this.node
  }

  requireEditable(): void {
    assertNodeEditable(this.scene, this.id)
  }

  /** Edits the layer; a field given as undefined is left alone. */
  change(changes: Partial<SceneNode>): void {
    this.requireEditable()
    const given = omitBy(changes, (value) => value === undefined) as Partial<SceneNode>
    if (Object.keys(given).length === 0) return

    const before = this.scene.getNode(this.id)
    // Auto-sizing text measures its new content, as the editor's updates do.
    const applied = { ...given, ...textAutoResizeChanges(before, given) }
    const fields = Object.keys(applied)
    // Figma overrides only what an edit changes, so setting a layer's own value claims nothing.
    const overridden = fields.filter(
      (field) => !before || !isEqual(Reflect.get(applied, field), Reflect.get(before, field))
    )
    this.scene.updateNode(this.id, applied)
    recordInstanceOverride(this.scene, this.id, overridden)
    if (fields.some((field) => BOUNDS_FIELDS.has(field))) {
      this.refitGroups(this.scene.getNode(this.id)?.parentId)
    }
  }

  /** `change` for an edit that overrides exactly the fields `overriding`, whatever they held. */
  override(
    changes: Partial<SceneNode>,
    overriding: readonly string[] = Object.keys(changes)
  ): void {
    this.scene.updateNode(this.id, changes)
    recordInstanceOverride(this.scene, this.id, [...overriding])
  }

  /**
   * Readies an edit to a property a layer inside an instance always takes from its component.
   * Figma refuses it there, naming the setter and the property it would have overridden (Figma
   * desktop 126); an async method's rejection names no setter, so it passes none. Slot content is
   * the instance's own and keeps the edit: a slot still showing the component's default content
   * is claimed first, as Figma does on the first edit, so a later sync leaves it alone.
   */
  claim(property: FollowedProperty, setter: string | null): void {
    const { parentId } = this.node
    const scope = parentId ? slotScope(this.scene, parentId) : null
    if (scope?.kind === 'slot') claimSlotContent(this.scene, scope)
    if (scope?.kind !== 'locked') return
    const refusal = `This property cannot be overridden in an instance: ${property}`
    throw new Error(setter ? `in set_${setter}: ${refusal}` : refusal)
  }

  /** Refits the groups a changed layer sits in, as Figma does after a script's edit. */
  refitGroups(parentId: string | null | undefined): void {
    const parent = this.scene.getNode(parentId ?? '')
    if (!parent || !FITTED_CONTAINER_TYPES.has(parent.type)) return
    fitEnclosingGroups(this.scene, [parent.id], this.host.groupFitOptions)
  }
}
