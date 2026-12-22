import { compact } from 'es-toolkit'
import { computed, ref, watch } from 'vue'

import type { useIconSearch } from '@kalka/vue'

import { lastIconSet } from '@/app/editor/icon-picker/history'
import { iconPrefix } from '@/app/editor/icon-picker/sections'
import { formatNumber } from '@/app/i18n/number'

/** The set the picker looks in, kept from one visit to the next, and what is known of each set. */
export function useIconSets({ set, sets, failed, query }: ReturnType<typeof useIconSearch>) {
  /** The current set was restored from the last visit, rather than chosen or asked for. */
  const restored = ref(false)

  /** Starts a visit on the set asked for, or else on the one it ended with last time. */
  function visit(asked?: string) {
    restored.value = !asked && lastIconSet.value !== ''
    set.value = asked ?? (lastIconSet.value || null)
  }

  /** Looks in one set from now on, or in every set. */
  function choose(prefix: string | null) {
    restored.value = false
    lastIconSet.value = prefix ?? ''
    set.value = prefix
  }

  // A restored set may be gone from the source: every set is searched then, rather than leaving
  // each later visit failed. A set somebody chose stays, and says that it failed.
  watch(failed, (now) => {
    if (now && restored.value && query.value.trim() === '') choose(null)
  })

  const byPrefix = computed(() => new Map(sets.value.map((info) => [info.prefix, info])))

  /** The current set in a line: its name, license and size. */
  const summary = computed(() => {
    const info = set.value === null ? undefined : byPrefix.value.get(set.value)
    return info && compact([info.name, info.license, formatNumber(info.total)]).join(' · ')
  })
  const licenseOf = (icon: string) => byPrefix.value.get(iconPrefix(icon))?.license

  return { visit, choose, summary, licenseOf }
}
