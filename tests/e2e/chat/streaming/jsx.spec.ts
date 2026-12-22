import type { Page } from '@playwright/test'

import { CanvasHelper } from '#tests/helpers/canvas'
import { artboardDrawing } from '#tests/helpers/canvas/artboard-tiers'
import type { AgentCanvas } from '#tests/helpers/chat/agent-canvas'
import { expect, test } from '#tests/helpers/chat/fixture'

/** A card whose title arrives in two pieces, the second with the button under it. */
const TITLE = '<Text size={24} color="#ffffff">Streaming preview</Text>'
const BUTTON = '<Rect w={240} h={36} bg="#9747ff" rounded={8}/>'
const CARD = {
  jsx: `<Frame name="Streaming card" w={280} h={180} bg="#20242f" flex="col" p={20} gap={12} rounded={16}>${TITLE}${BUTTON}</Frame>`,
  placement: { x: 80, y: 80 },
  holdAfter: ['>Streaming', '</Frame>']
}
const NOTHING_CHANGED = { children: [], undo: false }

/** A placeholder of the card's size, for the card to take the place of. */
const addPlaceholder = (artboard: AgentCanvas, x = 80) =>
  artboard.add('FRAME', { name: 'Placeholder', x, y: 80, width: 280, height: 180 })
const inPlaceOf = (id: string) => ({ ...CARD, placement: { ...CARD.placement, replace_id: id } })

const draft = (page: Page) => page.locator('iframe[data-kalka-ghost]')
const drawnLayer = (page: Page, id: string) => page.locator(`iframe[data-kalka-artboard="${id}"]`)

test('a card shows while it is written, touches the document once, and is undone at once', async ({
  artboard,
  draw,
  page
}) => {
  const canvas = new CanvasHelper(page)
  const expectView = async (name: string) => {
    await canvas.waitForRender()
    expect(await canvas.screenshotCanvasRegion(640, 400)).toMatchSnapshot(
      `jsx-streaming-${name}.png`
    )
  }

  const drawing = await draw(CARD)
  expect(await artboard.document()).toEqual(NOTHING_CHANGED)
  await expectView('open-text')

  const begun = await artboard.preview()
  await drawing.next()
  await expect.poll(() => artboard.preview()).not.toBe(begun)
  await expectView('complete-preview')
  expect(await artboard.document()).toEqual(NOTHING_CHANGED)
  await artboard.look({ panX: 30, panY: 20, zoom: 0.75 })
  await expectView('zoomed-preview')

  await drawing.commit()
  expect(await drawing.requests()).toBe(2)
  await expect.poll(() => artboard.preview()).toBe('')
  expect(await artboard.document()).toEqual({ children: [expect.any(String)], undo: true })
  await artboard.undo()
  expect(await artboard.document()).toEqual(NOTHING_CHANGED)
})

test('the layer a card replaces stays until the card is there, and comes back with Undo', async ({
  artboard,
  draw
}) => {
  const placeholder = await addPlaceholder(artboard)
  const untouched = { children: [placeholder], undo: false }

  const drawing = await draw(inPlaceOf(placeholder))
  expect(await artboard.document()).toEqual(untouched)

  await drawing.commit()
  expect((await artboard.document()).children).not.toContain(placeholder)
  await artboard.undo()
  expect(await artboard.document()).toEqual(untouched)
})

test('the agent works on where it started while the user looks at another page', async ({
  artboard,
  configuredChat: chat,
  draw,
  page
}) => {
  const started = await artboard.pageInView()
  const other = await artboard.addPage('Other')
  const drawing = await draw(CARD)

  await artboard.goTo(other)
  expect(await artboard.preview()).toBe('')
  await expect(page.getByTestId('chat-stop-button')).toBeVisible()

  // The chat tells where the agent is, and so does the list of pages, in the same panel.
  const whereabouts = page.getByTestId('chat-run-location')
  await expect(whereabouts).toContainText('is working on “Page 1”')
  await page.getByTestId('left-panel-layers-tab').click()
  const row = page.getByTestId('pages-row').filter({ hasText: 'Page 1' })
  await expect(row.getByTestId('presence-markers')).toBeVisible()
  await chat.chatTab.click()

  await whereabouts.getByRole('button', { name: 'Go to page' }).click()
  await expect.poll(() => artboard.preview()).not.toBe('')
  await expect(whereabouts).toHaveCount(0)

  await artboard.goTo(other)
  await drawing.commit()
  expect((await artboard.document(started)).children).toHaveLength(1)
  expect((await artboard.document(other)).children).toHaveLength(0)
  expect(await artboard.pageInView()).toBe(other)
})

test.describe('a card that is never finished leaves nothing behind', () => {
  test('when the user stops it', async ({ artboard, draw, page }) => {
    await draw(CARD)
    await page.getByTestId('chat-stop-button').click()
    await expect.poll(() => artboard.preview()).toBe('')
    expect(await artboard.document()).toEqual(NOTHING_CHANGED)
  })

  test('when the provider gives up on it', async ({ artboard, draw }) => {
    const drawing = await draw({ ...CARD, refused: true })
    await drawing.finish()
    await expect.poll(() => artboard.preview()).toBe('')
    expect(await artboard.document()).toEqual(NOTHING_CHANGED)
  })

  test('when the connection breaks', async ({ artboard, draw }) => {
    const drawing = await draw(CARD)
    await drawing.disconnect()
    await expect.poll(() => artboard.preview()).toBe('')
    expect(await artboard.document()).toEqual(NOTHING_CHANGED)
  })
})

test('the agent’s cursor follows what it writes, inside the outline of its draft', async ({
  artboard,
  draw
}) => {
  const cursor = async () => {
    const store = await artboard.store()
    return store.evaluate(({ state }) => {
      const agent = state.presenceCursors.find(({ kind }) => kind === 'agent')
      return { x: agent?.x ?? 0, y: agent?.y ?? 0, outlines: agent?.outline?.length ?? 0 }
    })
  }

  const drawing = await draw(CARD)
  // The card and its text are outlined. The cursor is past the end of the text, so that the
  // agent's name never covers the words being written.
  await expect.poll(cursor).toMatchObject({ outlines: 2 })
  const atText = await cursor()
  expect(atText.x).toBeGreaterThan(100)
  expect(atText.y).toBeGreaterThan(100)

  await drawing.next()
  await expect.poll(async () => (await cursor()).y, 'at the button').toBeGreaterThan(130)

  await drawing.commit()
  await expect.poll(async () => (await cursor()).outlines, 'the real layer instead').toBe(0)
})

test('the browser draws the draft in place of the layer it replaces', async ({
  artboard,
  draw,
  page
}) => {
  const placeholder = await addPlaceholder(artboard)
  const drawing = await draw(inPlaceOf(placeholder))
  await expect(draft(page).contentFrame().getByText('Streaming')).toBeAttached()
  await expect(drawnLayer(page, placeholder)).toHaveCSS('visibility', 'hidden')
  expect(await artboard.document()).toEqual({ children: [placeholder], undo: false })

  await drawing.next()
  await expect(draft(page).contentFrame().getByText('Streaming preview')).toBeAttached()

  await drawing.commit()
  await expect(draft(page)).toHaveCount(0)
  const [card = ''] = (await artboard.document()).children
  const title = drawnLayer(page, card).contentFrame().getByText('Streaming preview')
  await expect(title).toBeAttached()
})

test('a draft also hides a layer too far from the view to be drawn by the browser', async ({
  artboard,
  draw,
  page
}) => {
  const far = await addPlaceholder(artboard, 9000)
  // A plain box stands in for it, then a picture of it.
  const standIn = async () => (await artboardDrawing(page, far)).standIn
  await expect.poll(standIn).toMatch(/^(div|canvas)$/)

  const drawing = await draw(inPlaceOf(far))
  await expect(draft(page).contentFrame().getByText('Streaming')).toBeAttached()
  await expect.poll(async () => (await artboardDrawing(page, far)).hidden).toBe(true)

  await drawing.commit()
  await expect(draft(page)).toHaveCount(0)
  const [card = ''] = (await artboard.document()).children
  const text = async () => (await artboardDrawing(page, card)).text
  await expect.poll(text).toContain('Streaming preview')
})
