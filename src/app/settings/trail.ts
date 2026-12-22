import { computed, ref, watch, type Ref } from 'vue'

/**
 * The pages opened since Settings was, so the bar's arrows go back and forth between them. The
 * browser's own Back leaves Settings, which have one entry in its history.
 */
export function useSettingsTrail<Page extends string>(
  page: Readonly<Ref<Page>>,
  go: (page: Page) => void
) {
  const visited = ref<Page[]>([page.value]) as Ref<Page[]>
  const at = ref(0)

  watch(
    page,
    (next) => {
      // Moved by an arrow: the trail already holds the page.
      if (visited.value[at.value] === next) return
      visited.value = [...visited.value.slice(0, at.value + 1), next]
      at.value = visited.value.length - 1
    },
    { flush: 'sync' }
  )

  function step(by: 1 | -1): void {
    const target = visited.value.at(at.value + by)
    if (target === undefined || at.value + by < 0) return
    const from = at.value
    at.value = from + by
    go(target)
    // An editor with unsaved changes may hold the move back, or let it through later.
    if (page.value !== target) at.value = from
  }

  return {
    canGoBack: computed(() => at.value > 0),
    canGoForward: computed(() => at.value < visited.value.length - 1),
    goBack: () => step(-1),
    goForward: () => step(1)
  }
}
