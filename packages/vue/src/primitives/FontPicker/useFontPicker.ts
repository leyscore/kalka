import { tryOnScopeDispose, watchImmediate } from '@vueuse/core'
import { useFilter } from 'reka-ui'
import { computed, shallowRef, watch } from 'vue'

import type { FontFamilyOption } from '@kalka/core/text'

import { useRetainedActivity } from '#vue/lifecycle/retention/context'

export type { FontFamilyOption, FontFamilySource } from '@kalka/core/text'

type FontFamilies = string[] | FontFamilyOption[]

/** Whether the browser lets the page list the fonts installed on the computer. */
export type FontAccessState = 'unsupported' | 'prompt' | 'granted' | 'denied'

export interface FontAccessController {
  state: () => FontAccessState
  /** Asks for access and lists the installed families. */
  load: () => Promise<FontFamilies>
}

/** Options for {@link useFontPicker}. */
export interface UseFontPickerOptions {
  /** The chosen family, written when another is picked. */
  modelValue: { value: string }
  /** Lists the families to choose from; called when the picker first opens. */
  listFamilies: () => Promise<FontFamilies>
  /** The host's access to installed fonts, when it depends on a permission. */
  localFontAccess?: FontAccessController
  /** Called once a family is picked. */
  onSelect?: (family: string) => void
}

const asOption = (item: string | FontFamilyOption): FontFamilyOption =>
  typeof item === 'string' ? { family: item, source: 'local' } : item

/** The families a font picker lists, loaded when it opens, with its search and its choice. */
export function useFontPicker({
  modelValue,
  listFamilies,
  localFontAccess,
  onSelect
}: UseFontPickerOptions) {
  const families = shallowRef<FontFamilyOption[]>([])
  const searchTerm = shallowRef('')
  const open = shallowRef(false)
  const loading = shallowRef(false)
  const accessState = shallowRef<FontAccessState>(localFontAccess?.state() ?? 'granted')

  function readAccess() {
    if (localFontAccess) accessState.value = localFontAccess.state()
  }

  /** The load under way. One that was replaced or cancelled leaves the list alone. */
  let current: symbol | undefined

  function cancelLoad() {
    current = undefined
    loading.value = false
  }

  async function load(source: () => Promise<FontFamilies>) {
    if (loading.value) return
    const request = Symbol('font families')
    current = request
    loading.value = true
    try {
      const items = await source()
      if (current !== request) return
      families.value = items.map(asOption)
      readAccess()
    } finally {
      if (current === request) loading.value = false
    }
  }

  async function loadFamilies() {
    if (families.value.length === 0) await load(listFamilies)
  }

  async function requestAccess() {
    if (localFontAccess) await load(() => localFontAccess.load())
  }

  /** Lists the families again, now if the list is open or the next time it opens. */
  async function refresh() {
    cancelLoad()
    families.value = []
    if (open.value) await loadFamilies()
  }

  watch(open, async (isOpen) => {
    if (!isOpen) return
    searchTerm.value = ''
    readAccess()
    await (accessState.value === 'prompt' ? requestAccess() : loadFamilies())
  })

  // A panel put away stops waiting for its fonts; it lists them when it is opened again.
  const active = useRetainedActivity()
  watchImmediate(
    () => active?.value === false,
    (inactive) => {
      if (inactive) cancelLoad()
    },
    { flush: 'sync' }
  )
  tryOnScopeDispose(cancelLoad)

  const { contains } = useFilter({ sensitivity: 'base' })
  const filtered = computed(() => {
    const term = searchTerm.value
    return term ? families.value.filter(({ family }) => contains(family, term)) : families.value
  })

  function select(family: string) {
    modelValue.value = family
    onSelect?.(family)
    open.value = false
  }

  return {
    families,
    searchTerm,
    open,
    filtered,
    loading,
    accessState,
    requestAccess,
    select,
    refresh
  }
}
