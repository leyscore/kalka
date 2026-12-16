import { expect, test, type Page } from '@playwright/test'
import * as v from 'valibot'

import { CanvasHelper } from '#tests/helpers/canvas'

/**
 * A design review on the canvas: the reviewer's numbered notes and score, Fix that hands a note
 * to the chat's agent, Ignore that sets it aside, both undoable from their notice.
 */

const ToolReply = v.object({ ok: v.literal(true), result: v.unknown() })

async function callAsReviewer(page: Page, name: string, args: Record<string, unknown>) {
  const reply = await page.evaluate(
    (call) =>
      window.kalka?.test?.automation?.('tool', {
        ...call,
        agent: { session: 'reviewer-session', kind: 'mcp', client: 'claude-code' }
      }),
    { name, args }
  )
  return v.parse(ToolReply, reply).result
}

async function open(page: Page) {
  await page.goto('/?test')
  await new CanvasHelper(page).waitForInit()
}

/** A landing with a hero and a button, and a review of it waiting for its notes. */
async function reviewedLanding(page: Page) {
  return page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('Store not available')
    const pageId = store.state.currentPageId
    const frame = store.graph.createNode('FRAME', pageId, {
      name: 'Landing',
      x: 40,
      y: 40,
      width: 640,
      height: 420
    })
    const hero = store.graph.createNode('FRAME', frame.id, {
      name: 'Hero',
      width: 640,
      height: 260
    })
    const button = store.graph.createNode('FRAME', frame.id, {
      name: 'Book',
      x: 40,
      y: 300,
      width: 160,
      height: 44
    })
    const round = 'review-1'
    const root = store.graph.getNode(store.graph.rootId)
    store.graph.updateNode(store.graph.rootId, {
      comments: [
        ...(root?.comments ?? []),
        {
          id: round,
          anchor: { pageId, nodeId: frame.id, x: 0, y: 0 },
          messages: [
            {
              id: 'm1',
              author: { kind: 'agent', name: 'Reviewer' },
              text: '',
              createdAt: Date.now()
            }
          ],
          resolved: false,
          agent: { name: 'Reviewer', state: 'working' },
          review: { kind: 'verdict', round, frames: [frame.id] }
        }
      ]
    })
    store.requestRefresh()
    return { round, hero: hero.id, button: button.id }
  })
}

test('the reviewer’s notes are numbered pins with a score, fixed or ignored undoably', async ({
  page
}) => {
  await open(page)
  const { round, hero, button } = await reviewedLanding(page)
  const bar = page.locator('[data-slot="review-bar"]')
  await expect(bar).toHaveAttribute('data-state', 'working')

  await callAsReviewer(page, 'add_review_note', {
    review_id: round,
    layer_id: hero,
    severity: 'blocking',
    problem: 'Nothing says what the page is for.',
    fix: 'Lead with “Book a repair in 2 minutes” at 48 px.'
  })
  await callAsReviewer(page, 'add_review_note', {
    review_id: round,
    layer_id: button,
    severity: 'minor',
    problem: 'The button is tight.',
    fix: 'Pad it 12 px by 20 px.'
  })
  await callAsReviewer(page, 'finish_review', {
    review_id: round,
    score: 6.5,
    summary: 'Clean structure; the hero does not say what to do.'
  })

  await expect(bar).toHaveAttribute('data-state', 'done')
  await expect(bar.locator('[data-slot="review-score"]')).toHaveText('6.5/10')
  const pins = page.locator('[data-slot="review-pin"]')
  await expect(pins).toHaveCount(2)
  await expect(pins.first()).toHaveText('1')
  await expect(pins.first()).toHaveAttribute('data-severity', 'blocking')

  await page.getByTestId('review-verdict-toggle').click()
  await expect(page.locator('[data-slot="review-verdict"]')).toContainText('Clean structure')

  // Ignore the second note: its pin goes, and Undo brings it back.
  await pins.nth(1).click()
  await expect(page.locator('[data-slot="review-finding-card"]')).toContainText('Pad it 12 px')
  await page.getByTestId('review-finding-ignore').click()
  await expect(pins).toHaveCount(1)
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(pins).toHaveCount(2)

  // Fix hands the first to the chat's agent: its pin shows it at work.
  await pins.first().click()
  await page.getByTestId('review-finding-fix').click()
  await expect(pins.first()).toHaveAttribute('data-status', 'fixing')
  await expect(page.getByTestId('review-fix-all')).toBeVisible()

  // Closing takes the review away, and Undo puts it back.
  await page.getByTestId('review-close').click()
  await expect(bar).toHaveCount(0)
  await page.getByRole('button', { name: 'Undo', exact: true }).last().click()
  await expect(bar).toBeVisible()
})
