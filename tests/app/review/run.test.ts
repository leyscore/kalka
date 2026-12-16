import { afterEach, describe, expect, test } from 'bun:test'

import {
  addReviewFinding,
  findCommentThread,
  projectMemoryOf,
  reviewFindings,
  SceneGraph,
  startDesignReview,
  type ReviewFindingThread
} from '@kalka/scene-graph'

import { takeQueuedChatPrompt } from '@/app/ai/chat/queued-prompt'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
import { recordLayerActivity } from '@/app/presence/activity'
import { fixFindings, fixPrompt, ignoreFinding, reviewTargets } from '@/app/review/run'

const stores: EditorStore[] = []
afterEach(() => {
  for (const store of stores.splice(0)) store.preparationController.dispose()
})

const agent = { id: 'agent-1', name: 'Wren', kind: 'chat' as const }

function document() {
  const store = createEditorStore(new SceneGraph())
  stores.push(store)
  const page = store.graph.getPages()[0]
  const old = store.graph.createNode('FRAME', page.id, { name: 'Old', width: 400, height: 300 })
  const landing = store.graph.createNode('FRAME', page.id, {
    name: 'Landing',
    x: 600,
    width: 1440,
    height: 900
  })
  const hero = store.graph.createNode('FRAME', landing.id, {
    name: 'Hero',
    width: 1440,
    height: 600
  })
  return { store, page, old, landing, hero }
}

function withFindings(count: number) {
  const parts = document()
  const review = startDesignReview(parts.store.graph, [parts.landing.id], 'Reviewer')
  if (!review) throw new Error('no review')
  for (let index = 1; index <= count; index++) {
    addReviewFinding(
      parts.store.graph,
      review.review.round,
      {
        nodeId: parts.hero.id,
        severity: 'important',
        problem: `Problem ${index}.`,
        fix: `Fix ${index}.`
      },
      { kind: 'agent', name: 'Reviewer' }
    )
  }
  const findings = reviewFindings(parts.store.graph, review.review.round)
  return { ...parts, round: review.review.round, findings }
}

describe('what a review looks at', () => {
  test('the frames holding the selection come first', () => {
    const { store, old, hero } = document()
    store.select([hero.id, old.id])
    expect(reviewTargets(store).sort()).toEqual(
      [store.graph.getNode(hero.id)?.parentId, old.id].sort()
    )
  })

  test('without a selection, the frames agents wrote last', () => {
    const { store, old, landing, hero } = document()
    recordLayerActivity(store, agent, 'write', [old.id], 1_000)
    recordLayerActivity(store, agent, 'write', [hero.id], 60 * 60_000)
    expect(reviewTargets(store)).toEqual([landing.id])
  })

  test('nothing an agent wrote and nothing selected leaves nothing to review', () => {
    const { store } = document()
    expect(reviewTargets(store)).toEqual([])
  })
})

describe('acting on findings', () => {
  test('Fix hands findings to the chat agent with each layer, note and thread', () => {
    const { store, hero, findings } = withFindings(2)
    const prompt = fixPrompt(store, findings)
    expect(prompt).toContain(
      `1. important on "Hero" (${hero.id}) (thread ${findings[0]?.id}): Problem 1. Fix: Fix 1.`
    )
    expect(prompt).toContain('reply_to_comment')

    const done = fixFindings(store, findings, {
      request: 'Fix 2 notes',
      title: 'Review',
      chosen: 'Fix all'
    })
    expect(done).not.toBeNull()
    const queued = takeQueuedChatPrompt(store)
    expect(queued?.displayText).toBe('Fix 2 notes')
    expect(queued?.nodes?.map((node) => node.id)).toEqual([hero.id])
    for (const finding of findings)
      expect(findCommentThread(store.graph, finding.id)?.agent).toEqual({
        name: 'agent',
        state: 'working'
      })
    expect(projectMemoryOf(store.graph).decisions.map((d) => [d.title, d.source])).toEqual([
      ['Review', 'review']
    ])

    done?.undo()
    for (const finding of findings)
      expect(findCommentThread(store.graph, finding.id)?.agent).toBeUndefined()
    expect(projectMemoryOf(store.graph).decisions).toEqual([])
  })

  test('Ignore sets a finding aside, with the fix it turned down in the journal, and undoes', () => {
    const { store, landing, findings } = withFindings(1)
    const finding = findings[0] as ReviewFindingThread
    const done = ignoreFinding(store, finding, {
      title: 'Review of Landing',
      chosen: 'Keep note 1'
    })
    expect(findCommentThread(store.graph, finding.id)?.resolved).toBe(true)
    const [decision] = projectMemoryOf(store.graph).decisions
    expect(decision).toMatchObject({
      chosen: 'Keep note 1',
      rejected: ['Fix 1.'],
      why: 'Problem 1.',
      nodeIds: [landing.id],
      source: 'review'
    })
    done.undo()
    expect(findCommentThread(store.graph, finding.id)?.resolved).toBe(false)
    expect(projectMemoryOf(store.graph).decisions).toEqual([])
  })

  test('Fix leaves alone findings already handed over', () => {
    const { store, findings } = withFindings(1)
    expect(fixFindings(store, findings, { request: 'r', title: 't', chosen: 'c' })).not.toBeNull()
    expect(fixFindings(store, findings, { request: 'r', title: 't', chosen: 'c' })).toBeNull()
  })
})
