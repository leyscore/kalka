import { isEqual } from 'es-toolkit'

import { instanceExposureIssue } from '@kalka/scene-graph'
import type { ComponentPropertyDefinition, SceneNode } from '@kalka/scene-graph'

import { assertNodeEditable } from '#core/editor/capabilities'
import { editLayer } from '#core/editor/components/layer-fields'
import type { EditorContext } from '#core/editor/types'

import { componentAuthoringContext, ownLayers } from './context'
import { canShowValue, LAYER_FIELDS, type ExposableComponentField } from './fields'
import { EditedProperties } from './properties'
import { showValue } from './show'

/** What of a layer in a main component a property can drive, such as the words of a text. */
export class LinkableField {
  readonly #ctx: EditorContext
  readonly #layer: SceneNode
  readonly #owners: readonly SceneNode[]
  readonly #name: ExposableComponentField

  private constructor(
    ctx: EditorContext,
    { node, owners }: { node: SceneNode; owners: readonly SceneNode[] },
    name: ExposableComponentField
  ) {
    this.#ctx = ctx
    this.#layer = node
    this.#owners = owners
    this.#name = name
  }

  /** Null when no property can drive it; throws when the layer or its component is locked. */
  static open(ctx: EditorContext, layerId: string, name: ExposableComponentField) {
    const place = componentAuthoringContext(ctx.graph, layerId)
    if (!place?.fields.includes(name)) return null
    for (const { id } of [place.node, place.owner]) assertNodeEditable(ctx.graph, id)
    return new LinkableField(ctx, place, name)
  }

  /** Has the field show a property from now on. */
  link(propertyId: string): boolean {
    const property = this.#owners
      .flatMap((owner) => owner.componentPropertyDefinitions)
      .find(({ id }) => id === propertyId)
    if (!property || !this.#canShow(property)) return false
    const links = [...this.#otherLinks(), { propertyId, field: this.#name }]
    if (isEqual(links, this.#layer.componentPropertyReferences)) return true
    const label = 'Link component property'
    this.#ctx.undo.runBatch(label, () => {
      this.#writeLinks(label, links)
      // A linked layer shows the property's default, as every instance without a value does.
      showValue(this.#ctx, this.#layer, this.#name, property.defaultValue)
    })
    return true
  }

  /** Leaves the field to the layer itself. */
  unlink(): void {
    const others = this.#otherLinks()
    if (others.length < this.#layer.componentPropertyReferences.length)
      this.#writeLinks('Detach component property', others)
  }

  /** Links the field to a new property whose default is what the layer shows, and gives its id. */
  expose(name: string): string | null {
    const { type, read } = LAYER_FIELDS[this.#name]
    return this.#ctx.undo.runBatch('Create component property', () => {
      const [shared] = this.#owners
      const properties = EditedProperties.open(this.#ctx, shared.id)
      const id = properties?.add({ name, type, defaultValue: read(this.#layer) }) ?? null
      // Read again, now that its component has the property.
      if (id) LinkableField.open(this.#ctx, this.#layer.id, this.#name)?.link(id)
      return id
    })
  }

  #canShow({ type, defaultValue }: ComponentPropertyDefinition): boolean {
    const isRightType = type === LAYER_FIELDS[this.#name].type
    return isRightType && canShowValue(this.#ctx.graph, this.#layer, this.#name, defaultValue)
  }

  #otherLinks() {
    return this.#layer.componentPropertyReferences.filter(({ field }) => field !== this.#name)
  }

  #writeLinks(
    label: string,
    componentPropertyReferences: SceneNode['componentPropertyReferences']
  ) {
    editLayer(this.#ctx, label, this.#layer.id, { componentPropertyReferences })
  }
}

/** The layers a property is linked to, and by which field. */
export const getComponentPropertyBindings = (
  { graph }: EditorContext,
  ownerId: string,
  propertyId: string
) =>
  ownLayers(graph, ownerId).flatMap(({ id: nodeId, name, componentPropertyReferences }) =>
    componentPropertyReferences
      .filter((link) => link.propertyId === propertyId)
      .map(({ field }) => ({ nodeId, name, field }))
  )

/** Shows a nested instance's properties on instances of its component, as Figma does. */
export function setInstanceExposed(ctx: EditorContext, nodeId: string, exposed: boolean): boolean {
  const node = ctx.graph.getNode(nodeId)
  if (node?.type !== 'INSTANCE') return false
  const issue = instanceExposureIssue(ctx.graph, node)
  // An instance left with nothing to expose can still be hidden.
  if (issue && (exposed || issue !== 'nothing-to-expose')) return false
  assertNodeEditable(ctx.graph, nodeId)
  if (node.isExposedInstance !== exposed)
    editLayer(ctx, exposed ? 'Expose nested instance' : 'Hide nested instance', nodeId, {
      isExposedInstance: exposed
    })
  return true
}
