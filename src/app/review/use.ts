import { computed, shallowRef, toRaw, type ShallowRef } from 'vue'

import {
  deleteDesignReview,
  documentComments,
  reviewFindings,
  type CommentThread,
  type ReviewFindingThread,
  type SceneGraph
} from '@kalka/scene-graph'
import { useReviewMessages } from '@kalka/vue'

import { MAX_AGENTS } from '@/app/ai/chat/team'
import { trackComments } from '@/app/comments/service'
import type { EditorStore } from '@/app/editor/active-store'
import { openSettings } from '@/app/settings/open'
import { useLeftPanel } from '@/app/shell/left-panel/use'
import { toast } from '@/app/shell/ui'

import {
  fixFindings,
  ignoreFinding,
  latestReview,
  pendingFindings,
  reviewTargets,
  startReview
} from './run'

/** Where a finding stands for the person: still to decide, handed to the agent, fixed, or set aside. */
export type FindingStatus = 'open' | 'fixing' | 'fixed' | 'ignored'

export function findingStatus(finding: ReviewFindingThread): FindingStatus {
  if (finding.resolved) return 'ignored'
  if (finding.agent?.state === 'answered') return 'fixed'
  if (finding.agent) return 'fixing'
  return 'open'
}

type ReviewTexts = ReturnType<typeof useReviewMessages>['value']

/**
 * Asks the reviewer to look at `frames`, by default what the agents made last, and says why when
 * it cannot start: nothing to review, every agent place taken, or no model it can use.
 */
export async function requestReview(
  store: EditorStore,
  texts: ReviewTexts,
  frames: readonly string[] = reviewTargets(store)
): Promise<void> {
  if (frames.length === 0) {
    toast.info(texts.nothingToReview)
    return
  }
  const result = await startReview(store, frames, texts.reviewerName, {
    onError: () => undefined
  })
  if (!('error' in result)) return
  if (result.error === 'nothing') toast.info(texts.nothingToReview)
  else if (result.error === 'busy') toast.info(texts.reviewBusy({ max: MAX_AGENTS }))
  else
    toast.error(texts.reviewNeedsModel, {
      label: texts.openAISettings,
      run: () => openSettings('ai')
    })
}

/** The finding open beside its pin, per document. */
const openFindings = new WeakMap<SceneGraph, ShallowRef<string | null>>()

function openFindingOf(store: EditorStore): ShallowRef<string | null> {
  const graph = toRaw(store.graph)
  let open = openFindings.get(graph)
  if (!open) {
    open = shallowRef<string | null>(null)
    openFindings.set(graph, open)
  }
  return open
}

/**
 * The document's newest design review as the canvas and the chat show it, and what the person
 * does with it: ask for one, fix or ignore findings, close it. Every action can be undone from
 * the notice it shows.
 */
export function useDesignReview(store: EditorStore) {
  const texts = useReviewMessages()
  const { show } = useLeftPanel()
  const openFinding = computed({
    get: () => {
      void store.state.sceneVersion
      return openFindingOf(store).value
    },
    set: (id) => {
      openFindingOf(store).value = id
    }
  })

  const review = computed(() => {
    void store.state.sceneVersion
    trackComments(store.graph)
    return latestReview(store)
  })
  const findings = computed(() => {
    const current = review.value
    if (!current) return []
    trackComments(store.graph)
    return reviewFindings(store.graph, current.review.round)
  })
  const pending = computed(() => findings.value.filter((f) => findingStatus(f) === 'open'))
  const working = computed(() => review.value?.agent?.state === 'working')
  const stopped = computed(() => review.value?.agent?.state === 'failed')

  function frameName(): string {
    const first = review.value?.review.frames[0]
    return (first && store.graph.getNode(first)?.name) || ''
  }

  async function request(frames = reviewTargets(store)): Promise<void> {
    openFinding.value = null
    await requestReview(store, texts.value, frames)
  }

  function fix(targets: readonly ReviewFindingThread[]): void {
    if (targets.length === 0) return
    const done = fixFindings(store, targets, {
      request:
        targets.length === 1
          ? texts.value.fixOneRequest({ number: targets[0].review.number })
          : texts.value.fixAllRequest(targets.length),
      title: texts.value.decisionTitle({ name: frameName() }),
      chosen: targets
        .map((finding) =>
          texts.value.decisionFixed({ number: finding.review.number, fix: finding.review.fix })
        )
        .join('; ')
    })
    if (!done) return
    openFinding.value = null
    show('ai')
    toast.info(texts.value.sentToAgent, { label: texts.value.undo, run: done.undo })
  }

  function ignore(finding: ReviewFindingThread): void {
    const done = ignoreFinding(store, finding, {
      title: texts.value.decisionTitle({ name: frameName() }),
      chosen: texts.value.decisionIgnored({ number: finding.review.number })
    })
    openFinding.value = null
    toast.info(texts.value.noteIgnored, { label: texts.value.undo, run: done.undo })
  }

  /** Takes the review off the canvas; Undo in the notice puts it back as it was. */
  function close(): void {
    const current = review.value
    if (!current) return
    const graph = toRaw(store.graph)
    const round = current.review.round
    const removed: CommentThread[] = structuredClone(
      documentComments(graph).filter((thread) => thread.review?.round === round)
    )
    deleteDesignReview(graph, round)
    openFinding.value = null
    store.requestRefresh()
    toast.info(texts.value.closeReview, {
      label: texts.value.undo,
      run: () => {
        graph.updateNode(graph.rootId, { comments: [...documentComments(graph), ...removed] })
        store.requestRefresh()
      }
    })
  }

  return {
    review,
    findings,
    pending,
    working,
    stopped,
    openFinding,
    request,
    retry: () => request(review.value?.review.frames ?? []),
    fix,
    fixAll: () => {
      const current = review.value
      if (current) fix(pendingFindings(store, current.review.round))
    },
    ignore,
    close
  }
}
