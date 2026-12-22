import { useLocalStorage } from '@vueuse/core'
import { uniq } from 'es-toolkit'
import * as v from 'valibot'

import { ICON_NAME } from '@kalka/scene-graph'

/** How many icons the picker offers again. */
const REMEMBERED = 24

const IconNamesSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.array(v.pipe(v.string(), v.regex(ICON_NAME)))
)

/** The icons placed last in any document, the last first. The picker opens without what is not. */
export const recentIcons = useLocalStorage<string[]>('kalka:recent-icons', [], {
  serializer: {
    read: v.parser(v.fallback(IconNamesSchema, [])),
    write: (names) => JSON.stringify(names)
  }
})

/** The prefix of the set that was last searched, or nothing when it was all of them. */
export const lastIconSet = useLocalStorage('kalka:icon-set', '')

export function rememberIcon(name: string): void {
  recentIcons.value = uniq([name, ...recentIcons.value]).slice(0, REMEMBERED)
}
