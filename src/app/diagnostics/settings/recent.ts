import { tryOnScopeDispose } from '@vueuse/core'
import { uniq } from 'es-toolkit/array'
import { computed, ref, shallowRef, watch } from 'vue'

import {
  diagnostics,
  type DiagnosticCategory,
  type DiagnosticEvent,
  type DiagnosticEventSummary
} from '@/app/diagnostics'
import { useLatest } from '@/app/settings/latest'

/** How many events "Show more" adds, and how many there are to begin with. */
const PAGE = 20
const PROBLEMS = new Set<DiagnosticEvent['level']>(['warning', 'error'])

export type DiagnosticsLevelFilter = 'all' | 'problems'

interface RecentOptions {
  /** Puts an event into words. There can be thousands, so only those on the page are. */
  summarize: (event: DiagnosticEvent) => DiagnosticEventSummary
  /** Hears that events were added or deleted, and of those there are to begin with. */
  onRecorded: () => unknown
}

/** The latest events, newest first, narrowed down by the two filters. */
export function useRecentDiagnostics({ summarize, onRecorded }: RecentOptions) {
  const recorded = shallowRef<DiagnosticEvent[]>([])
  const level = ref<DiagnosticsLevelFilter>('all')
  const category = ref<DiagnosticCategory | 'all'>('all')
  const shown = ref(PAGE)
  watch([level, category], () => (shown.value = PAGE))

  const categories = computed(() => uniq(recorded.value.map((event) => event.category)))
  const found = computed(() => {
    const byLevel =
      level.value === 'all'
        ? recorded.value
        : recorded.value.filter((event) => PROBLEMS.has(event.level))
    if (category.value === 'all') return byLevel
    return byLevel.filter((event) => event.category === category.value)
  })

  const { begin } = useLatest()
  async function read(): Promise<void> {
    const wanted = begin()
    const events = await diagnostics.list()
    if (wanted()) recorded.value = events
  }
  function refresh(): void {
    void read()
    onRecorded()
  }
  tryOnScopeDispose(diagnostics.subscribe(refresh))
  refresh()

  return {
    level,
    category,
    categories,
    total: computed(() => found.value.length),
    visible: computed(() => found.value.slice(0, shown.value).map(summarize)),
    hasMore: computed(() => shown.value < found.value.length),
    showMore: () => (shown.value += PAGE)
  }
}
