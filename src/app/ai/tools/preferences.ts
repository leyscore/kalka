import { useLocalStorage } from '@vueuse/core'
import * as v from 'valibot'
import { computed } from 'vue'

import { configurableAITools, isAIToolEnabled } from './catalog'

type ToolOverrides = Record<string, boolean>

/** What is stored, or no choice at all when it cannot be read. */
const storedOverrides = v.fallback(
  v.pipe(v.string(), v.parseJson(), v.record(v.string(), v.boolean())),
  {}
)

/** The tools the person turned on or off, by name; the others keep their default. */
export const aiToolOverrides = useLocalStorage<ToolOverrides>(
  'kalka:ai:tool-access',
  {},
  { serializer: { read: (stored) => v.parse(storedOverrides, stored), write: JSON.stringify } }
)

export const disabledAITools = computed<string[]>({
  get() {
    const overrides = aiToolOverrides.value
    return configurableAITools.flatMap(({ name }) =>
      isAIToolEnabled(name, overrides) ? [] : [name]
    )
  },
  set(disabled) {
    aiToolOverrides.value = Object.fromEntries(
      configurableAITools.map(({ name }) => [name, !disabled.includes(name)])
    )
  }
})
