import { exposableInstances, type ComponentPropertyDefinition } from '@kalka/scene-graph'

import type { EditorContext } from '#core/editor/types'

import { componentAuthoringContext } from './context'
import type { ExposableComponentField } from './fields'
import { getComponentPropertyBindings, LinkableField, setInstanceExposed } from './links'
import { EditedProperties } from './properties'

/**
 * A main component's text, boolean and swap properties: the properties themselves (in
 * `properties`), and the layers they drive (in `links`).
 */
export function createComponentAuthoringActions(ctx: EditorContext) {
  type PropertyType = ComponentPropertyDefinition['type']
  const propertiesOf = (ownerId: string) => EditedProperties.open(ctx, ownerId)

  return {
    getComponentPropertyAuthoring: (nodeId: string) => componentAuthoringContext(ctx.graph, nodeId),
    getComponentPropertyBindings: (ownerId: string, id: string) =>
      getComponentPropertyBindings(ctx, ownerId, id),
    getExposableInstances: (componentId: string) => exposableInstances(ctx.graph, componentId),
    setInstanceExposed: (nodeId: string, exposed: boolean) =>
      setInstanceExposed(ctx, nodeId, exposed),

    createComponentProperty: (
      ownerId: string,
      name: string,
      type: PropertyType,
      defaultValue: string
    ) => propertiesOf(ownerId)?.add({ name, type, defaultValue }) ?? null,
    renameComponentProperty: (ownerId: string, id: string, name: string) =>
      propertiesOf(ownerId)?.rename(id, name) ?? false,
    setComponentPropertyDefault: (ownerId: string, id: string, value: string) =>
      propertiesOf(ownerId)?.setDefault(id, value) ?? false,
    deleteComponentProperty: (ownerId: string, id: string) =>
      propertiesOf(ownerId)?.remove(id) ?? false,
    moveComponentProperty: (ownerId: string, id: string, index: number) =>
      propertiesOf(ownerId)?.move(id, index) ?? false,

    exposeComponentProperty: (nodeId: string, field: ExposableComponentField, name: string) =>
      LinkableField.open(ctx, nodeId, field)?.expose(name) ?? null,
    /** Links a layer's field to a property, which it shows from then on; null takes it off. */
    bindComponentProperty: (
      nodeId: string,
      field: ExposableComponentField,
      propertyId: string | null
    ): boolean => {
      const linkable = LinkableField.open(ctx, nodeId, field)
      if (propertyId) return linkable?.link(propertyId) ?? false
      linkable?.unlink()
      return linkable !== null
    }
  }
}
