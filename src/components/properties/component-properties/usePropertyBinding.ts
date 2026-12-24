import { computed } from 'vue'

import type { ComponentPropertyType } from '@kalka/scene-graph'
import { useComponentPropertyAuthoring, usePanelMessages } from '@kalka/vue'

import { freeName } from './free-name'

export type BindableField = 'TEXT' | 'VISIBLE' | 'INSTANCE_SWAP'

/** The kind of property each field can follow, and the message that names the field. */
const FIELDS = {
  INSTANCE_SWAP: { type: 'INSTANCE_SWAP', name: 'nestedInstance' },
  TEXT: { type: 'TEXT', name: 'textContent' },
  VISIBLE: { type: 'BOOLEAN', name: 'layerVisibility' }
} as const satisfies Record<BindableField, { type: ComponentPropertyType; name: string }>

/** Lets a field of a layer in a main component be driven by one of the component's properties. */
export function usePropertyBinding(field: BindableField) {
  const messages = usePanelMessages()
  const { bind, context, definitions, editable, expose, selectOwner } =
    useComponentPropertyAuthoring()

  const { type, name } = FIELDS[field]
  /** Read from the context each time: a layer changes in place, so a computed would not tell. */
  const layer = () => context.value?.node
  const fieldLabel = computed(() => messages.value[name])
  /** The property the field follows now. */
  const definition = computed(() => {
    const link = layer()?.componentPropertyReferences.find((item) => item.field === field)
    return link && definitions.value.find((item) => item.id === link.propertyId)
  })

  /** What a property made for this layer is called: a visibility one says it shows the layer. */
  function stem() {
    const layerName = layer()?.name.trim()
    if (!layerName) return fieldLabel.value
    return field === 'VISIBLE' ? messages.value.showLayer({ name: layerName }) : layerName
  }

  return {
    available: computed(() => context.value?.fields.includes(field) ?? false),
    compatible: computed(() => definitions.value.filter((item) => item.type === type)),
    definition,
    editable,
    fieldLabel,
    goToProperty: selectOwner,
    bind(propertyId: string | null) {
      const node = layer()
      if (node) bind(node.id, field, propertyId)
    },
    create() {
      const node = layer()
      if (node) expose(node.id, field, freeName(stem(), definitions.value))
    }
  }
}
