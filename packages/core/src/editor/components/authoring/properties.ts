import { isEqual, uniq } from 'es-toolkit'

import { createComponentPropertyId, removeComponentProperty } from '@kalka/scene-graph'
import type { ComponentPropertyDefinition, SceneNode } from '@kalka/scene-graph'

import { assertNodeEditable } from '#core/editor/capabilities'
import { editLayer, recordLayerFields } from '#core/editor/components/layer-fields'
import { EditedVariantSet } from '#core/editor/components/variants/set'
import type { EditorContext } from '#core/editor/types'

import { componentPropertySources, definesProperties, isPropertyNameTaken } from './context'
import { canShowValue, isAuthoredType, isPropertyValue } from './fields'
import { showValue } from './show'

type NewProperty = Pick<ComponentPropertyDefinition, 'name' | 'type' | 'defaultValue'>

/**
 * The properties a main component or a set defines, open for editing. Each command is one undo
 * step, and says whether it could do what was asked.
 */
export class EditedProperties {
  readonly #ctx: EditorContext
  readonly #owner: SceneNode

  private constructor(ctx: EditorContext, owner: SceneNode) {
    this.#ctx = ctx
    this.#owner = owner
  }

  /** Null for a layer that defines no properties; throws for one that cannot be edited. */
  static open(ctx: EditorContext, ownerId: string): EditedProperties | null {
    const owner = ctx.graph.getNode(ownerId)
    if (!definesProperties(owner)) return null
    assertNodeEditable(ctx.graph, ownerId)
    return new EditedProperties(ctx, owner)
  }

  /** Adds a property after the others, and gives its id. */
  add({ name: typed, type, defaultValue }: NewProperty): string | null {
    const name = this.#freeName(typed)
    if (!name || !isAuthoredType(type)) return null
    if (!isPropertyValue(this.#ctx.graph, type, defaultValue)) return null
    const id = createComponentPropertyId()
    this.#write('Create component property', [
      ...this.#owner.componentPropertyDefinitions,
      { id, name, type, defaultValue }
    ])
    return id
  }

  rename(id: string, typed: string): boolean {
    const property = this.#find(id)
    const name = property && this.#freeName(typed, id)
    if (!name) return false
    if (property.name !== name) this.#change('Rename component property', id, { name })
    return true
  }

  /**
   * Changes what the property is worth until an instance says otherwise, and the layers that show
   * it.
   */
  setDefault(id: string, defaultValue: string): boolean {
    const { graph, undo } = this.#ctx
    const property = this.#find(id)
    if (!property || !isPropertyValue(graph, property.type, defaultValue)) return false
    const shownBy = componentPropertySources(graph, this.#owner.id, id)
    if (!shownBy.every(({ node, field }) => canShowValue(graph, node, field, defaultValue)))
      return false
    for (const { node } of shownBy) assertNodeEditable(graph, node.id)
    if (property.defaultValue === defaultValue) return true
    const label = 'Change component property default'
    undo.runBatch(label, () => {
      this.#change(label, id, { defaultValue })
      for (const { node, field } of shownBy) showValue(this.#ctx, node, field, defaultValue)
    })
    return true
  }

  /** Removes a property, the links of the layers it drives and the values instances give it. */
  remove(id: string): boolean {
    if (!this.#find(id)) return false
    const { graph } = this.#ctx
    const concerned = graph
      .nodesSetting('componentPropertyReferences', 'componentPropertyAssignments')
      .filter(
        ({ componentPropertyReferences: links, componentPropertyAssignments: values }) =>
          links.some(({ propertyId }) => propertyId === id) || Object.hasOwn(values, id)
      )
    recordLayerFields(
      this.#ctx,
      'Delete component property',
      uniq([this.#owner.id, ...concerned.map((layer) => layer.id)]),
      [
        'componentPropertyDefinitions',
        'componentPropertyReferences',
        'componentPropertyAssignments'
      ],
      () => removeComponentProperty(graph, this.#owner.id, id)
    )
    return true
  }

  /**
   * Gives a property the place `index` in the list, counted without slots, which do not move. In a
   * set, this also reorders the values in every variant's name.
   */
  move(id: string, index: number): boolean {
    const { componentPropertyDefinitions: definitions, type, id: ownerId } = this.#owner
    const movable = definitions.filter((property) => property.type !== 'SLOT')
    const moved = movable.find((property) => property.id === id)
    if (!moved || !(index in movable)) return false
    const order = movable.filter((property) => property !== moved).toSpliced(index, 0, moved)
    const reordered = definitions.map((property) =>
      property.type === 'SLOT' ? property : (order.shift() ?? property)
    )
    if (isEqual(reordered, definitions)) return true
    if (type === 'COMPONENT_SET') {
      const set = EditedVariantSet.open(this.#ctx, ownerId)
      return !!set?.orderProperties(reordered.map((property) => property.id))
    }
    this.#write('Reorder component properties', reordered)
    return true
  }

  /** A text, boolean or swap property; variants and slots are edited elsewhere. */
  #find(id: string): ComponentPropertyDefinition | undefined {
    const found = this.#owner.componentPropertyDefinitions.find((property) => property.id === id)
    return found && isAuthoredType(found.type) ? found : undefined
  }

  /** A typed name without the space around it; null when it is empty or another property's. */
  #freeName(typed: string, ownId?: string): string | null {
    const name = typed.trim()
    const taken = isPropertyNameTaken(this.#ctx.graph, this.#owner, { name, id: ownId })
    return name && !taken ? name : null
  }

  #change(label: string, id: string, changes: Partial<ComponentPropertyDefinition>): void {
    const changed = this.#owner.componentPropertyDefinitions.map((property) =>
      property.id === id ? { ...property, ...changes } : property
    )
    this.#write(label, changed)
  }

  #write(label: string, componentPropertyDefinitions: ComponentPropertyDefinition[]): void {
    editLayer(this.#ctx, label, this.#owner.id, { componentPropertyDefinitions })
  }
}
