import { expect, test, type Page } from '@playwright/test'
import * as v from 'valibot'

import { openStory } from '#tests/helpers/storybook'

const ModeValuesJSON = v.pipe(v.string(), v.parseJson(), v.record(v.string(), v.number()))

/** The story lists what a bound value knows, with a button for each step of an edit. */
async function openBinding(page: Page) {
  await openStory(page, 'vue-sdk-primitives-bindablevalue--mode-editing')
  const values = page.getByLabel('Mode values')
  return {
    state: page.getByLabel('Binding state'),
    identity: page.getByLabel('Binding identity'),
    values,
    async press(...names: string[]) {
      for (const name of names) await page.getByRole('button', { name, exact: true }).click()
    },
    read: async () => v.parse(ModeValuesJSON, await values.innerText())
  }
}

test('a value bound to a deleted variable remembers it until it is detached', async ({ page }) => {
  const binding = await openBinding(page)
  const identity = await binding.identity.innerText()
  expect(identity).not.toBe('')
  await binding.press('Remove variable definition')
  await expect(binding.state).toHaveText('unresolved')
  await expect(binding.identity).toHaveText(identity)

  // There is nothing to write an edit to.
  await binding.press('Begin edit', 'Set 12')
  await expect(binding.state).toHaveText('unresolved')
  await expect(binding.values).toHaveText('null')
  await binding.press('Detach')
  await expect(binding.state).toHaveText('unbound')
})

for (const [end, steps] of [
  ['cancelled', ['Cancel']],
  ['committed, then undone', ['Commit', 'Undo']]
] as const) {
  test(`an edit keeps to the modes it began in, and is taken back when ${end}`, async ({
    page
  }) => {
    const binding = await openBinding(page)
    const sorted = async () => Object.values(await binding.read()).sort((a, b) => a - b)
    const before = await binding.read()
    await binding.press('Begin edit', 'Set 12')
    expect(await sorted()).toEqual([12, 12, 40])
    await binding.press('Change selection and mode', 'Set 20')
    expect(await sorted()).toEqual([20, 20, 40])
    await binding.press(...steps)
    expect(await binding.read()).toEqual(before)
  })
}
