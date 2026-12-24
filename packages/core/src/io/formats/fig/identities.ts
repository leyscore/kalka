import { parseGuidOrNull } from '@kalka/fig/node-change'
import { guidToString } from '@kalka/kiwi/fig/guid'
import type { SceneGraph, SceneNode } from '@kalka/scene-graph'
import type { GUID } from '@kalka/scene-graph/primitives'

/** Where new local IDs start, and which variables and modes must not keep the ID they have. */
export interface FigIdentityOptions {
  /** No new local ID is lower than this. */
  firstLocalId: number
  /** Variables, collections and modes whose own ID names something else in the file. */
  isReserved?: (id: string) => boolean
}

/**
 * The GUIDs one `.fig` write gives its records, no two of them the same.
 *
 * What has an ID with a GUID's shape is saved under it, so a file saved twice names its layers,
 * variables and modes the same way and links made in Figma keep working. The rest get new ones,
 * above every ID the document uses.
 */
export class FigIdentities {
  /** The next new local ID, shared with the serializers, which take some too. */
  readonly nextLocalId: { value: number }
  /** Every GUID given out, as `session:local`. */
  readonly taken = new Set<string>()
  readonly layers = new Map<string, GUID>()
  /** Variables, and the collections holding them. */
  readonly variables = new Map<string, GUID>()
  readonly modes = new Map<string, GUID>()
  readonly componentProperties = new Map<string, GUID>()

  /** The layer each GUID read from a file came with, as its `source.id`. */
  readonly #importedBy = new Map<string, string>()
  /** The layers no GUID was read for, which only have the ID Kalka gave them. */
  readonly #unread: string[] = []
  readonly #propertyIds: ReadonlySet<string>
  readonly #isReserved: (id: string) => boolean

  constructor(
    private readonly graph: SceneGraph,
    { firstLocalId, isReserved = () => false }: FigIdentityOptions
  ) {
    this.#isReserved = isReserved
    this.#propertyIds = componentPropertyIds(graph)
    this.nextLocalId = { value: Math.max(firstLocalId, this.#highestLocalId() + 1) }
  }

  /** A GUID nothing in the document has. */
  mint(sessionID = 0): GUID {
    const guid = { sessionID, localID: this.nextLocalId.value++ }
    this.take(guid)
    return guid
  }

  take(guid: GUID): void {
    this.taken.add(guidToString(guid))
  }

  /** Names a page: the GUID it was read under, else its own ID, else a new one. */
  assignPage(page: SceneNode): GUID {
    const known = page.source.id ? this.#ifFree(page.source.id) : this.#ownGuid(page)
    const guid = known ?? this.mint()
    this.assignLayer(page.id, guid)
    return guid
  }

  assignLayer(id: string, guid: GUID): void {
    this.layers.set(id, guid)
    this.take(guid)
  }

  /**
   * Names the layers made in Kalka by their IDs. One opened from a file has its record's GUID as
   * its ID, so it finds that record again even when something, such as a room's copy of it,
   * cleared its `source.id`. Layers that still have one are named by the serializer.
   */
  assignOwnLayers(): void {
    for (const id of this.#unread) {
      if (id === this.graph.rootId || this.layers.has(id)) continue
      const guid = this.#ownGuid({ id })
      if (guid) this.assignLayer(id, guid)
    }
  }

  /** Names shared styles before any layer cites them. */
  assignStyles(styles: readonly SceneNode[]): void {
    for (const style of styles) {
      if (this.layers.has(style.id)) continue
      const read = parseGuidOrNull(style.source.id ?? '')
      this.assignLayer(style.id, (read && this.#ifFree(guidToString(read))) ?? this.#mintStyle())
    }
  }

  /** Names every collection, its modes, then its variables. */
  assignVariables(): void {
    const keep = (id: string) => !this.#isReserved(id)
    for (const [id, collection] of this.graph.variableCollections) {
      this.variables.set(id, this.#keepOrMint(id, keep(id)))
      for (const { modeId } of collection.modes)
        this.modes.set(modeId, this.#keepOrMint(modeId, keep(modeId)))
      for (const variableId of collection.variableIds)
        this.variables.set(variableId, this.#keepOrMint(variableId, keep(variableId)))
    }
  }

  assignComponentProperties(): void {
    for (const id of this.#propertyIds) this.componentProperties.set(id, this.#keepOrMint(id))
  }

  /** The GUID a layer's record is written under; null when this write has no record for it. */
  written(node: SceneNode): GUID | null {
    return this.layers.get(node.id) ?? parseGuidOrNull(node.source.id ?? '')
  }

  #keepOrMint(id: string, allowed = true): GUID {
    const guid = allowed && !this.#importedBy.has(id) ? this.#ifFree(id) : null
    if (!guid) return this.mint()
    this.take(guid)
    return guid
  }

  /** The GUID an ID spells, unless it spells none or it is taken. */
  #ifFree(id: string): GUID | null {
    return this.taken.has(id) ? null : parseGuidOrNull(id)
  }

  /** The GUID a layer's own ID spells, unless another layer was read under it. */
  #ownGuid({ id }: Pick<SceneNode, 'id'>): GUID | null {
    const importer = this.#importedBy.get(id)
    return importer === undefined || importer === id ? this.#ifFree(id) : null
  }

  /** Styles are numbered in the session Figma's own new layers use, where a layer may be. */
  #mintStyle(): GUID {
    while (this.taken.has(`1:${this.nextLocalId.value}`)) this.nextLocalId.value++
    return this.mint(1)
  }

  /**
   * Whether a layer's `source.id` names the record it was read from. A style's is an ID of its
   * own, which only does when it has a GUID's shape; one made by token import or paste does not.
   */
  #namesRecord(id: string, sourceId: string): boolean {
    return parseGuidOrNull(sourceId) !== null || this.graph.getNode(id)?.sharedStyleType === null
  }

  /** Sessions 0 and 1 are the ones new GUIDs use; reads who came with which GUID on the way. */
  #highestLocalId(): number {
    let highest = 0
    const see = (id: string) => {
      const guid = parseGuidOrNull(id)
      if (guid && guid.sessionID <= 1) highest = Math.max(highest, guid.localID)
    }
    for (const [id, sourceId] of this.graph.sourceIds()) {
      if (sourceId) this.#importedBy.set(sourceId, id)
      if (!sourceId || !this.#namesRecord(id, sourceId)) this.#unread.push(id)
      see(sourceId || id)
    }
    for (const [id, collection] of this.graph.variableCollections) {
      see(id)
      for (const { modeId } of collection.modes) see(modeId)
      for (const variableId of collection.variableIds) see(variableId)
    }
    for (const id of this.#propertyIds) see(id)
    return highest
  }
}

/** Every component property the document defines, refers to or sets. */
function componentPropertyIds(graph: SceneGraph): Set<string> {
  const ids = new Set<string>()
  const users = graph.nodesSetting(
    'componentPropertyDefinitions',
    'componentPropertyReferences',
    'componentPropertyAssignments',
    'variantPropSpecs'
  )
  for (const user of users) {
    for (const { id } of user.componentPropertyDefinitions) ids.add(id)
    for (const { propertyId } of user.componentPropertyReferences) ids.add(propertyId)
    for (const id of Object.keys(user.componentPropertyAssignments)) ids.add(id)
    for (const { propDefId } of user.variantPropSpecs) ids.add(propDefId)
  }
  return ids
}
