import { describe, expect, test } from 'bun:test'

import * as v from 'valibot'

import {
  addReviewFinding,
  commentThreadsSchema,
  deleteDesignReview,
  designReviews,
  documentComments,
  failDesignReview,
  findDesignReview,
  finishDesignReview,
  handReviewFindingsTo,
  isReviewThread,
  openReviewFindings,
  reviewFindings,
  SceneGraph,
  setCommentResolved,
  startDesignReview,
  takeBackReviewFindings
} from '@kalka/scene-graph'

const reviewer = { kind: 'agent' as const, name: 'Reviewer' }

function landing() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const frame = graph.createNode('FRAME', page.id, { name: 'Landing', width: 1440, height: 900 })
  const hero = graph.createNode('FRAME', frame.id, { name: 'Hero', width: 1440, height: 600 })
  const button = graph.createNode('FRAME', hero.id, { name: 'CTA', width: 8, height: 8 })
  return { graph, page, frame, hero, button }
}

function started() {
  const parts = landing()
  const review = startDesignReview(parts.graph, [parts.frame.id], 'Reviewer', 1000)
  if (!review) throw new Error('no review')
  return { ...parts, review, round: review.review.round }
}

describe('design reviews', () => {
  test('a review starts as working on the frames it looks at, pinned on the first', () => {
    const { graph, page, frame, review } = started()
    expect(review.anchor).toEqual({ pageId: page.id, nodeId: frame.id, x: 0, y: 0 })
    expect(review.agent).toEqual({ name: 'Reviewer', state: 'working' })
    expect(review.review).toEqual({ kind: 'verdict', round: review.id, frames: [frame.id] })
    expect(designReviews(graph).map((thread) => thread.id)).toEqual([review.id])
    expect(isReviewThread(review)).toBe(true)
  })

  test('nothing to review starts nothing', () => {
    const { graph } = landing()
    expect(startDesignReview(graph, ['missing'], 'Reviewer')).toBeNull()
    expect(documentComments(graph)).toEqual([])
  })

  test('findings are numbered in the order found and pinned inside their layer', () => {
    const { graph, hero, button, round } = started()
    const first = addReviewFinding(
      graph,
      round,
      {
        nodeId: hero.id,
        severity: 'blocking',
        problem: ' Two equal buttons. ',
        fix: 'Keep one filled.'
      },
      reviewer
    )
    const second = addReviewFinding(
      graph,
      round,
      { nodeId: button.id, severity: 'minor', problem: 'Tight.', fix: 'Pad 12 px.' },
      reviewer
    )
    if ('error' in first || 'error' in second) throw new Error('not added')
    expect(first.review.number).toBe(1)
    expect(second.review.number).toBe(2)
    expect(first.messages[0]?.text).toBe('Two equal buttons.')
    expect(first.anchor).toMatchObject({ nodeId: hero.id, x: 12, y: 12 })
    // A pin stays inside a layer smaller than its inset.
    expect(second.anchor).toMatchObject({ nodeId: button.id, x: 4, y: 4 })
    expect(reviewFindings(graph, round).map((finding) => finding.review.number)).toEqual([1, 2])
  })

  test('a finding needs a review, a layer and a problem', () => {
    const { graph, hero, round } = started()
    const input = { nodeId: hero.id, severity: 'important' as const, problem: 'x', fix: 'y' }
    expect(addReviewFinding(graph, 'nope', input, reviewer)).toEqual({ error: 'No review "nope".' })
    expect(addReviewFinding(graph, round, { ...input, nodeId: 'gone' }, reviewer)).toEqual({
      error: 'No layer "gone".'
    })
    expect('error' in addReviewFinding(graph, round, { ...input, problem: '  ' }, reviewer)).toBe(
      true
    )
  })

  test('finishing sets the score, kept between 0 and 10 by halves, and the verdict', () => {
    const { graph, round } = started()
    finishDesignReview(graph, round, { score: 7.3, summary: ' Clear hierarchy. ' })
    const done = findDesignReview(graph, round)
    expect(done?.review.score).toBe(7.5)
    expect(done?.agent?.state).toBe('answered')
    expect(done?.messages[0]?.text).toBe('Clear hierarchy.')
    finishDesignReview(graph, round, { score: 14, summary: 'x' })
    expect(findDesignReview(graph, round)?.review.score).toBe(10)
  })

  test('a review stopped before its score says so', () => {
    const { graph, round } = started()
    failDesignReview(graph, round)
    expect(findDesignReview(graph, round)?.agent?.state).toBe('failed')
  })

  test('findings handed to the agent, ignored, or taken back leave the open list', () => {
    const { graph, hero, round } = started()
    const ids = ['a', 'b', 'c'].map((problem) => {
      const added = addReviewFinding(
        graph,
        round,
        { nodeId: hero.id, severity: 'important', problem, fix: 'fix' },
        reviewer
      )
      if ('error' in added) throw new Error(added.error)
      return added.id
    })
    expect(handReviewFindingsTo(graph, [ids[0] ?? ''], 'agent')).toEqual([ids[0]])
    setCommentResolved(graph, ids[1] ?? '', true, 'Ada')
    expect(openReviewFindings(graph, round).map((finding) => finding.id)).toEqual([ids[2]])
    // A finding already handed over or ignored is not handed again.
    expect(handReviewFindingsTo(graph, ids, 'agent')).toEqual([ids[2]])
    takeBackReviewFindings(graph, ids)
    expect(openReviewFindings(graph, round).map((finding) => finding.id)).toEqual([ids[0], ids[2]])
  })

  test('a saved review reads back, and deleting it removes its findings with it', () => {
    const { graph, hero, round } = started()
    addReviewFinding(
      graph,
      round,
      { nodeId: hero.id, severity: 'blocking', problem: 'p', fix: 'f' },
      reviewer
    )
    finishDesignReview(graph, round, { score: 6, summary: 's' })
    const saved: unknown = structuredClone(documentComments(graph))
    const read = v.parse(commentThreadsSchema, saved)
    expect(read).toEqual(documentComments(graph))
    deleteDesignReview(graph, round)
    expect(documentComments(graph)).toEqual([])
  })
})
