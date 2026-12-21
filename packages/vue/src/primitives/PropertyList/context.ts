import { computed } from 'vue'

import { createContext } from '#vue/internal/create-context'
import { buttonElement } from '#vue/internal/part-attrs'

import type { PropertyListContext, PropertyListKey, PropertyListPartProps } from './types'

// Injection cannot carry which property the list holds, so readers name it; `usePropertyListPart`
// checks that they name the right one.
const [useAnyPropertyList, provideAnyPropertyList] =
  createContext<Pick<PropertyListContext, 'propKey'>>('PropertyList')

export const providePropertyList: <Key extends PropertyListKey>(
  list: PropertyListContext<Key>
) => void = provideAnyPropertyList

export function usePropertyList<Key extends PropertyListKey>(): PropertyListContext<Key> {
  return useAnyPropertyList() as PropertyListContext<Key>
}

export function usePropertyListPart<Key extends PropertyListKey>(
  propKey: Key
): PropertyListContext<Key> {
  const list = usePropertyList<Key>()
  if (list.propKey === propKey) return list
  throw new Error(`[kalka] A "${propKey}" part cannot be used in a "${list.propKey}" PropertyList`)
}

/** A button of the list: its attributes, turned off with the list, and `press` when clicked. */
export function usePropertyListButton<Key extends PropertyListKey>(
  name: string,
  props: () => PropertyListPartProps<Key>,
  press: (list: PropertyListContext<Key>) => void
) {
  const list = usePropertyListPart(props().propKey)
  const disabled = computed(() => props().disabled === true || list.disabled.value)
  const button = computed(() => ({
    ...buttonElement(props()),
    disabled: disabled.value,
    'data-slot': name,
    onClick: () => disabled.value || press(list)
  }))
  return { list, button }
}
