import type { Page } from '@playwright/test'
import { escapeRegExp } from 'es-toolkit'

import { AgentCanvas } from '#tests/helpers/chat/agent-canvas'
import { expect, test } from '#tests/helpers/chat/fixture'

const PILOT = 'tests/fixtures/vectorize/pilot_avatar.png'
const PYTHON = 'tests/fixtures/vectorize/python_logo.png'

/** The selected layer, offered over the field until it is pointed at. */
const offered = (page: Page) => page.locator('[data-slot="chat-add-selection-context"]')
const removeButtons = (page: Page) => page.getByRole('button', { name: /^Remove image/ })

/** Selects a new rectangle on the canvas, and gives its ID. */
async function selectLayer(page: Page, name: string): Promise<string> {
  const canvas = new AgentCanvas(page)
  const id = await canvas.add('RECTANGLE', { name })
  await canvas.select(id)
  return id
}

test('the selected layer can be pointed at, let go, and sent with the message', async ({
  configuredChat: chat,
  page
}) => {
  const layer = await selectLayer(page, 'Pinned hero')
  const chip = page.locator('[data-slot="chat-context-chip"]')
  await expect(offered(page)).toContainText('Pinned hero')
  await offered(page).click()
  await expect(offered(page)).toHaveCount(0)
  await expect(chip.locator('img')).toBeVisible()
  await chip.getByRole('button').click()
  await expect(chip).toHaveCount(0)

  // The Attach menu points at the selected layer as well.
  await page.getByTestId('chat-attach').click()
  await page.getByRole('button', { name: 'Point on canvas' }).click()
  await expect(chip).toContainText('Pinned hero')
  await chat.submit('Make it larger')

  // The person sees a picture of the layer; its ID is for the model.
  await expect(chat.sentAttachment('Pinned hero')).toBeVisible()
  await expect(chat.userMessage()).not.toContainText('[Referenced nodes')
  const request = page.locator('html')
  await expect(request).toHaveAttribute('data-last-chat-request', new RegExp(escapeRegExp(layer)))
})

test('images wait in the field, where each can be taken off', async ({
  configuredChat: chat,
  page
}) => {
  await chat.attach(PILOT, PYTHON)
  const pilot = page.getByText('pilot_avatar.png', { exact: true })
  await expect(pilot).toBeVisible()
  await expect(page.getByText('python_logo.png', { exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'Remove image pilot_avatar.png' }).click()
  await expect(pilot).toBeHidden()
  await page.getByRole('button', { name: 'Remove image python_logo.png' }).click()
  await expect(removeButtons(page)).toHaveCount(0)
})

test('a message shows with its images as soon as it is sent', async ({ configuredChat: chat }) => {
  await chat.input.fill('Use these images for the new layout')
  await chat.attach(PILOT, PYTHON)
  await chat.sendButton.click()

  await expect(chat.userMessage()).toContainText('Use these images for the new layout')
  await expect(chat.sentAttachment('pilot_avatar.png')).toBeVisible()
  await expect(chat.sentAttachment('python_logo.png')).toBeVisible()
})

test('a layer sent together with an image is not spelled out in the message either', async ({
  configuredChat: chat,
  page
}) => {
  await selectLayer(page, 'Card')
  await chat.input.fill('Use this reference')
  await offered(page).click()
  await chat.attach(PILOT)
  await chat.sendButton.click()

  await expect(chat.userMessage()).toContainText('Use this reference')
  await expect(chat.userMessage()).not.toContainText('[Referenced nodes')
})

test.describe('dragging files over the chat', () => {
  const FILES = {
    'photo.png': { type: 'image/png', body: 'a drawing' },
    'icon.svg': {
      type: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="12"><rect width="24" height="12" fill="#f00"/></svg>'
    },
    'notes.txt': { type: 'text/plain', body: 'notes' }
  }

  /**
   * Takes files over the conversation, not over the field where they end up, and lets go of
   * them with `drop`. Resolves to whether the page would take them.
   */
  function drag(page: Page, names: (keyof typeof FILES)[], drop: 'drop' | 'hold') {
    const files = names.map((name) => ({ name, ...FILES[name] }))
    return page.getByTestId('chat-panel').evaluate(
      async (panel, dragged) => {
        const dataTransfer = new DataTransfer()
        for (const { name, type, body } of dragged.files) {
          const square = new OffscreenCanvas(8, 8)
          square.getContext('2d')?.fillRect(0, 0, 8, 8)
          const content = type === 'image/png' ? await square.convertToBlob() : body
          dataTransfer.items.add(new File([content], name, { type }))
        }
        const { left, top, width } = panel.getBoundingClientRect()
        const event = (type: string) =>
          new DragEvent(type, {
            dataTransfer,
            bubbles: true,
            cancelable: true,
            clientX: left + width / 2,
            clientY: top + 40
          })
        panel.dispatchEvent(event('dragenter'))
        const taken = !panel.dispatchEvent(event('dragover'))
        if (dragged.drop) panel.dispatchEvent(event('drop'))
        return taken
      },
      { files, drop: drop === 'drop' }
    )
  }

  const offer = (page: Page) => page.locator('[data-slot="drop-overlay"]')

  test('offers to attach images, and draws an SVG as a PNG', async ({
    configuredChat: chat,
    page
  }) => {
    await expect(chat.input).toBeVisible()
    expect(await drag(page, ['photo.png', 'icon.svg'], 'hold')).toBe(true)
    await expect(offer(page)).toContainText('Drop your images here')

    await drag(page, ['photo.png', 'icon.svg'], 'drop')
    await expect(offer(page)).toBeHidden()
    await expect(page.getByText('photo.png', { exact: true })).toBeVisible()
    await expect(page.getByText('icon.png', { exact: true })).toBeVisible()
  })

  test('offers nothing for other files, which are the window’s to open', async ({
    configuredChat: chat,
    page
  }) => {
    await expect(chat.input).toBeVisible()
    await drag(page, ['notes.txt'], 'hold')
    await expect(offer(page)).toBeHidden()
  })

  test('says why an image cannot be added to a message that has four', async ({
    configuredChat: chat,
    page
  }) => {
    await chat.attach(PILOT, PYTHON, PILOT, PYTHON)
    await expect(removeButtons(page)).toHaveCount(4)
    const reason = 'A message holds up to 4 images'

    await drag(page, ['photo.png'], 'hold')
    await expect(offer(page)).toContainText(reason)

    await drag(page, ['photo.png'], 'drop')
    await expect(offer(page)).toBeHidden()
    await expect(page.getByText(reason, { exact: true })).toBeVisible()
    await expect(removeButtons(page)).toHaveCount(4)
  })
})
