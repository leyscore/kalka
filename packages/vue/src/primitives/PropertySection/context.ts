import type { PrimitiveProps } from 'reka-ui'
import { computed } from 'vue'

import { createContext } from '#vue/internal/create-context'
import type { PropertySectionContext } from '#vue/primitives/PropertySection/types'

export const [usePropertySection, providePropertySection] =
  createContext<PropertySectionContext>('PropertySection')

/** The attributes and slot props every part of a section takes from it. */
export function usePropertySectionPart(name: string, element: () => PrimitiveProps) {
  const section = usePropertySection()
  const attrs = computed(() => ({
    ...section.stateAttrs.value,
    ...element(),
    'data-slot': name
  }))
  return { section, attrs, slotProps: section.slotProps }
}
