import type { PrototypeAction, SceneGraph, SceneNode } from '@kalka/scene-graph'

type LayerField = keyof SceneNode

/** What a layer keeps whatever its code says: its place, and how other things refer to it. */
const KEPT_FIELDS: ReadonlySet<LayerField> = new Set<LayerField>([
  'id',
  'parentId',
  'childIds',
  'type',
  'source',
  'overrideKey',
  'componentKey',
  'publishId',
  'sourceLibraryKey'
])

/**
 * Layers that are replaced rather than updated. An instance's overrides go by the ids of the
 * layers in it, and vector artwork is drawn anew from its paths.
 */
const REPLACED_TYPES: ReadonlySet<SceneNode['type']> = new Set([
  'INSTANCE',
  'VECTOR',
  'BOOLEAN_OPERATION'
] as const)

/** Layers nobody has paired yet, handed out in tree order. */
class Unpaired {
  private readonly queues = new Map<string, SceneNode[]>()
  private readonly taken = new Set<SceneNode>()

  constructor(
    layers: readonly SceneNode[],
    private readonly keysOf: (layer: SceneNode) => readonly string[]
  ) {
    for (const layer of layers) {
      for (const key of keysOf(layer)) {
        const queue = this.queues.get(key)
        if (queue) queue.push(layer)
        else this.queues.set(key, [layer])
      }
    }
  }

  /** The first layer left with the same key, by the `rank`th of the keys. */
  take(layer: SceneNode, rank: number): SceneNode | undefined {
    const queue = this.queues.get(this.keysOf(layer)[rank]) ?? []
    let found = queue.shift()
    while (found && this.taken.has(found)) found = queue.shift()
    if (found) this.taken.add(found)
    return found
  }
}

/** A layer goes with one of its type and name, or else with the next of its type. */
const pairingKeys = ({ type, name }: SceneNode) => [`${type}/${name}`, type]

/** The existing layer that each rendered one takes over from, where there is one. */
function pairLayers(existing: readonly SceneNode[], rendered: readonly SceneNode[]) {
  const unpaired = new Unpaired(existing, pairingKeys)
  const pairs = new Map<SceneNode, SceneNode>()
  // Names go first for all of them, so no layer takes one that another is named after.
  for (const rank of [0, 1]) {
    for (const layer of rendered) {
      const match = pairs.has(layer) ? undefined : unpaired.take(layer, rank)
      if (match) pairs.set(layer, match)
    }
  }
  return pairs
}

function isSame(a: unknown, b: unknown): boolean {
  if (a === b) return true
  // Most fields are plain values, which are not worth writing out to compare.
  if (typeof a !== 'object' || typeof b !== 'object') return false
  return JSON.stringify(a) === JSON.stringify(b)
}

/** The fields the code sets to something else than the layer has. */
function changedFields(existing: SceneNode, rendered: SceneNode): Partial<SceneNode> | undefined {
  const fields = (Object.keys(rendered) as LayerField[]).filter(
    (field) => !KEPT_FIELDS.has(field) && !isSame(existing[field], rendered[field])
  )
  if (fields.length === 0) return undefined
  return Object.fromEntries(fields.map((field) => [field, structuredClone(rendered[field])]))
}

class Reconciler {
  /** Where each rendered layer ended up: in the layer it took over from, or as itself. */
  readonly ids = new Map<string, string>()

  constructor(private readonly graph: SceneGraph) {}

  /** Leaves a rendered layer in the document, with everything in it. */
  keep(rendered: SceneNode): string {
    this.ids.set(rendered.id, rendered.id)
    for (const child of this.graph.getChildren(rendered.id)) this.keep(child)
    return rendered.id
  }

  /** Makes a layer what was rendered for it. Returns the id of the one that is left. */
  fold(rendered: SceneNode, existing: SceneNode): string {
    if (existing.type !== rendered.type || REPLACED_TYPES.has(existing.type))
      return this.replace(rendered, existing)
    const changes = changedFields(existing, rendered)
    if (changes) this.graph.updateNode(existing.id, changes)
    this.ids.set(rendered.id, existing.id)
    this.foldChildren(rendered.id, existing.id)
    this.graph.deleteNode(rendered.id)
    return existing.id
  }

  private replace(rendered: SceneNode, existing: SceneNode): string {
    const parent = existing.parentId === null ? undefined : this.graph.getNode(existing.parentId)
    if (parent)
      this.graph.insertChildAt(rendered.id, parent.id, parent.childIds.indexOf(existing.id))
    this.graph.deleteNode(existing.id)
    return this.keep(rendered)
  }

  private foldChildren(renderedId: string, existingId: string): void {
    const rendered = this.graph.getChildren(renderedId)
    const pairs = pairLayers(this.graph.getChildren(existingId), rendered)
    const childIds = rendered.map((child) => {
      const match = pairs.get(child)
      return match ? this.fold(child, match) : this.keep(child)
    })
    const kept = new Set(childIds)
    for (const child of this.graph.getChildren(existingId))
      if (!kept.has(child.id)) this.graph.deleteNode(child.id)
    childIds.forEach((id, index) => this.graph.insertChildAt(id, existingId, index))
  }

  /** Points the interactions that were rendered at the layers their targets ended up in. */
  redirectInteractions(): void {
    if ([...this.ids].every(([rendered, kept]) => rendered === kept)) return
    for (const id of new Set(this.ids.values())) {
      const reactions = this.graph.getNode(id)?.reactions ?? []
      if (reactions.length === 0) continue
      this.graph.updateNode(id, {
        reactions: reactions.map((reaction) => ({
          ...reaction,
          actions: reaction.actions.map((action) => this.redirect(action))
        }))
      })
    }
  }

  private redirect(action: PrototypeAction): PrototypeAction {
    switch (action.type) {
      case 'CONDITIONAL': {
        const blocks = action.blocks.map((block) => ({
          ...block,
          actions: block.actions.map((nested) => this.redirect(nested))
        }))
        return { ...action, blocks }
      }
      case 'NODE':
      case 'UPDATE_MEDIA_RUNTIME': {
        const destinationId = action.destinationId && this.ids.get(action.destinationId)
        return destinationId ? { ...action, destinationId } : action
      }
      default:
        return action
    }
  }
}

/**
 * Folds layers that were just rendered into the ones they are the new code of. Layers that match
 * keep their id, and change only where the code does. Roots go together by position: a rendered
 * root too many stays as it is, and an existing one too many is deleted. Returns the ids of the
 * roots, and the id each rendered layer ended up with.
 */
export function reconcileRenderedLayers(
  graph: SceneGraph,
  existingRootIds: readonly string[],
  renderedRootIds: readonly string[]
): { rootIds: string[]; ids: Map<string, string> } {
  const reconciler = new Reconciler(graph)
  const rootIds: string[] = []
  renderedRootIds.forEach((renderedId, position) => {
    const rendered = graph.getNode(renderedId)
    if (!rendered) return
    const existing = graph.getNode(existingRootIds[position] ?? '')
    rootIds.push(existing ? reconciler.fold(rendered, existing) : reconciler.keep(rendered))
  })
  for (const surplusId of existingRootIds.slice(renderedRootIds.length)) graph.deleteNode(surplusId)
  reconciler.redirectInteractions()
  return { rootIds, ids: reconciler.ids }
}
