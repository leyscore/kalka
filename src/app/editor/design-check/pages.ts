import { useTimeoutFn } from '@vueuse/core'
import { computed, ref, shallowRef } from 'vue'

import type { SceneGraph } from '@kalka/scene-graph'

import { countIssues, type DesignIssue } from './issue'

/** Milliseconds without a check: after an edit, then from one page to the next. */
const PAUSES = { idle: 800, step: 32 }

export interface PageChecksOptions {
  graph: () => SceneGraph
  /** The page on screen, which is checked elsewhere. */
  currentPageId: () => string
  /** Whether a large file has yet to load the page, which a check would make it do. */
  isPending: (pageId: string) => boolean
  /** Whether the user is in the middle of a gesture, which a check would slow down. */
  isBusy: () => boolean
  check: (pageId: string) => DesignIssue[]
  pauses?: typeof PAUSES
}

/** The page a layer is on. A page is on itself. */
export function pageOf(graph: SceneGraph, layerId: string | null | undefined): string | null {
  if (!layerId) return null
  return graph.closest(layerId, ({ type }) => type === 'CANVAS')?.id ?? null
}

/**
 * What is wrong on each page of the document. The page on screen is `report`ed; the others are
 * checked one by one while the user is idle, and again after they change.
 */
export function createPageChecks(options: PageChecksOptions) {
  const { graph, currentPageId, isPending, isBusy, check, pauses = PAUSES } = options
  /** The last answer for each page, which stands while a change waits to be checked. */
  const results = shallowRef<ReadonlyMap<string, readonly DesignIssue[]>>(new Map())
  const outdated = new Set<string>()
  let running = false

  const pause = ref(pauses.idle)
  const turn = useTimeoutFn(takeTurn, pause, { immediate: false })
  function wait(length: keyof typeof PAUSES) {
    pause.value = pauses[length]
    turn.start()
  }

  function report(pageId: string, issues: readonly DesignIssue[]) {
    outdated.delete(pageId)
    results.value = new Map(results.value).set(pageId, issues)
  }

  function forgetDeletedPages() {
    const deleted = new Set([...outdated].filter((pageId) => !graph().getNode(pageId)))
    if (deleted.size === 0) return
    for (const pageId of deleted) outdated.delete(pageId)
    results.value = new Map([...results.value].filter(([pageId]) => !deleted.has(pageId)))
  }

  function takeTurn() {
    if (isBusy()) {
      wait('idle')
      return
    }
    forgetDeletedPages()
    const waiting = [...outdated].filter((id) => id !== currentPageId() && !isPending(id))
    const pageId = waiting.at(0)
    if (!pageId) return
    report(pageId, check(pageId))
    if (waiting.length > 1) wait('step')
  }

  /** Checks a page again, once the user is idle. */
  function invalidate(pageId: string | null) {
    if (!running || !pageId) return
    outdated.add(pageId)
    wait('idle')
  }

  function stop() {
    running = false
    turn.stop()
    outdated.clear()
    results.value = new Map()
  }

  /** Checks every page anew: at first, and after a change of rules or of document. */
  function restart() {
    stop()
    running = true
    for (const { id } of graph().getPages()) invalidate(id)
  }

  const unchecked = computed(() => {
    const ids = graph()
      .getPages()
      .map(({ id }) => id)
    return ids.filter((id) => !results.value.has(id))
  })

  return {
    results,
    counts: computed(
      () => new Map(Array.from(results.value, ([id, issues]) => [id, countIssues(issues)]))
    ),
    /** Pages whose turn is to come. */
    queued: computed(() => unchecked.value.filter((id) => !isPending(id))),
    /** Pages that are checked once they are opened. */
    notLoaded: computed(() => unchecked.value.filter(isPending)),
    report,
    invalidate,
    restart,
    stop
  }
}
