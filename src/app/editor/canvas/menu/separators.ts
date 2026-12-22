import type { MenuEntry } from '@kalka/vue'

export const SEPARATOR: MenuEntry = { separator: true }

/** Groups end and start with their own rule: only one of two that meet is drawn, none at the ends. */
export function joinGroups(entries: MenuEntry[]): MenuEntry[] {
  return entries.filter(
    (entry, at) =>
      !entry.separator || (at > 0 && at < entries.length - 1 && !entries[at - 1]?.separator)
  )
}
