import type { SlotInstanceOption } from '@kalka/vue'

const HERE = 'This file'
const LIBRARY = 'Design system'

const COMPONENTS = {
  item: ['List item', HERE],
  'item-icon': ['List item / With icon', HERE],
  divider: ['Divider', HERE],
  button: ['Button', LIBRARY],
  avatar: ['Avatar', LIBRARY]
} as const

/** Components a demo slot can take; the list items are its preferred ones. */
export function slotComponents(...ids: (keyof typeof COMPONENTS)[]): SlotInstanceOption[] {
  return ids.map((id) => {
    const [name, source] = COMPONENTS[id]
    return { id, name, preferred: id.startsWith('item'), source }
  })
}
