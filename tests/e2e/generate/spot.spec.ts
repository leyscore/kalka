import { expect, test } from '#tests/helpers/chat/fixture'
import { pickMoreTool } from '#tests/helpers/editor/more-tools'

/** A real PNG, of one pixel. */
const PNG =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const PROMPT = 'Two hikers on a mountain ridge at dawn, wide view, soft golden light'

test('Kalka writes the prompt of a spot from the design, and the image fills it', async ({
  configuredChat: { page },
  artboard
}) => {
  const drawn: unknown[] = []
  const questions: string[] = []
  await page.route('https://openrouter.ai/api/v1/chat/completions', (route) => {
    questions.push(route.request().postData() ?? '')
    const message = { role: 'assistant', content: PROMPT }
    return route.fulfill({
      json: {
        id: 'test',
        model: 'test/model',
        created: 0,
        object: 'chat.completion',
        choices: [{ index: 0, message, finish_reason: 'stop' }],
        usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
      }
    })
  })
  await page.route('https://openrouter.ai/api/v1/images', (route) => {
    drawn.push(route.request().postDataJSON())
    return route.fulfill({ json: { data: [{ b64_json: PNG }] } })
  })

  const heroId = await page.evaluate(() => {
    const store = window.kalka?.getStore?.()
    if (!store) throw new Error('No document is open')
    const { graph, state } = store
    const screen = graph.createNode('FRAME', state.currentPageId, {
      name: 'Trail club',
      width: 800,
      height: 900
    })
    const hero = graph.createNode('RECTANGLE', screen.id, { name: 'Hero', width: 800, height: 450 })
    graph.createNode('TEXT', screen.id, {
      text: 'Walk further together',
      x: 40,
      y: 480,
      width: 400,
      height: 40
    })
    store.select([hero.id])
    return hero.id
  })

  await pickMoreTool(page, 'generate-image')
  const dialog = page.getByRole('dialog', { name: 'Generate image' })
  const prompt = dialog.getByTestId('generate-prompt')
  await expect(prompt).toHaveValue(PROMPT)
  await expect(dialog.getByTestId('generate-spot')).toContainText('Hero')
  await expect(dialog.getByTestId('generate-shape')).toContainText('16:9')
  expect(questions).toHaveLength(1)
  expect(questions[0]).toContain('Walk further together')
  expect(questions[0]).toContain('data:image/png;base64,')

  await dialog.getByTestId('generate-style').click()
  await page.getByRole('option', { name: 'Product photo' }).click()
  await expect.poll(() => questions.length).toBe(2)
  expect(questions[1]).toContain('studio product photograph')
  await expect(dialog.getByTestId('generate-suggest')).toBeEnabled()

  await prompt.fill('My own words')
  await dialog.getByRole('button', { name: 'Develop the prompt' }).click()
  await expect(prompt).toHaveValue(PROMPT)
  expect(questions[2]).toContain('My own words')
  await dialog.getByTestId('generate-restore').click()
  await expect(prompt).toHaveValue('My own words')
  await dialog.getByTestId('generate-submit').click()

  const fills = () =>
    page.evaluate((id) => window.kalka?.getStore?.()?.graph.getNode(id)?.fills, heroId)
  await expect.poll(async () => (await fills())?.[0]?.type).toBe('IMAGE')
  // Words sent as typed carry the chosen style.
  expect(drawn).toMatchObject([
    { prompt: expect.stringMatching(/^A high-resolution studio product photograph\. My own words/) }
  ])
  expect((await artboard.document()).children).toHaveLength(1)
  await page.evaluate(() => window.kalka?.getStore?.()?.undoAction())
  expect(await fills()).toEqual([])
})
