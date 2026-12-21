import type { MenuEntry } from '#vue/editor/menu-model/types'

/** The sections of a menu with a separator between those that have something to show. */
export function joinSections(sections: readonly (readonly MenuEntry[])[]): MenuEntry[] {
  const shown = sections.filter((section) => section.length > 0)
  return shown.flatMap((section, index) =>
    index > 0 ? [{ separator: true }, ...section] : section
  )
}
