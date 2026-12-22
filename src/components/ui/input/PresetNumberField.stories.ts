import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import { stage } from '@/components/ui/story'

import PresetNumberField from './PresetNumberField.vue'

const LABEL = 'Steps allowed per message'
const CUSTOM = 'Custom…'
const RANGE = 'Pick a whole number between 1 and 1000.'

/** The field in a panel starting from `initial`, with `below` able to read and set its `value`. */
const stepLimit = (initial = 50, below = '', disabled = false): StoryObj => ({
  render: stage(
    { PresetNumberField },
    `<div class="flex max-w-md flex-col gap-2 bg-panel p-4 text-surface">
      <PresetNumberField v-model:number="value" v-bind="field" />
      ${below}
    </div>`,
    () => ({
      value: ref(initial),
      field: {
        presets: [25, 50, 100, 200],
        min: 1,
        max: 1000,
        label: LABEL,
        customLabel: CUSTOM,
        rangeMessage: RANGE,
        disabled
      }
    })
  )
})

/** Shows what the owner holds, to tell a draft from a committed value. */
const COMMITTED =
  '<p data-test-id="committed" class="text-xs text-muted">Committed value: {{ value }}</p>'

export default { title: 'Design System/Inputs/Preset Number' } satisfies Meta

/** Opens the preset list, picks the custom entry and returns the revealed field. */
async function openCustomField(canvasElement: HTMLElement) {
  const story = within(canvasElement)
  await userEvent.click(story.getByRole('combobox', { name: LABEL }))
  await userEvent.click(within(document.body).getByRole('option', { name: CUSTOM }))
  return story.getByRole('spinbutton', { name: `${LABEL}: ${CUSTOM}` })
}

/** Replaces the field's text, then presses the key that ends `keys`. */
async function retype(field: HTMLElement, keys: string) {
  await userEvent.clear(field)
  await userEvent.type(field, keys)
}

export const PresetSelected = stepLimit(50, COMMITTED)

export const CustomSelected = stepLimit(137, COMMITTED)

export const Disabled = stepLimit(50, '', true)

/** The custom entry reveals a number field that starts from the current value. */
export const RevealsCustomField: StoryObj = {
  ...stepLimit(50, COMMITTED),
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('spinbutton', { name: LABEL })).toBeNull()
    await expect(await openCustomField(canvasElement)).toHaveValue(50)
  }
}

/** A draft outside the range shows the message and keeps the last committed value. */
export const RejectsOutOfRange: StoryObj = {
  ...stepLimit(50, COMMITTED),
  play: async ({ canvasElement }) => {
    const story = within(canvasElement)
    const field = await openCustomField(canvasElement)
    await retype(field, '0{Tab}')
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(story.getByText(RANGE)).toBeVisible()
    await expect(story.getByTestId('committed')).toHaveTextContent('Committed value: 50')
  }
}

/** Setting a value that is not a preset from outside switches to the custom field. */
export const FollowsExternalValue: StoryObj = {
  ...stepLimit(50, '<button type="button" @click="value = 137">Set externally</button>'),
  play: async ({ canvasElement }) => {
    const story = within(canvasElement)
    await expect(story.queryByRole('spinbutton')).toBeNull()
    await userEvent.click(story.getByRole('button', { name: 'Set externally' }))
    await expect(story.getByRole('spinbutton', { name: `${LABEL}: ${CUSTOM}` })).toHaveValue(137)
  }
}

/** Enter commits a valid custom value back to the owner. */
export const CommitsCustomValue: StoryObj = {
  ...stepLimit(50, COMMITTED),
  play: async ({ canvasElement }) => {
    const field = await openCustomField(canvasElement)
    await retype(field, '137{Enter}')
    await expect(field).toHaveAttribute('aria-invalid', 'false')
    await expect(within(canvasElement).getByTestId('committed')).toHaveTextContent(
      'Committed value: 137'
    )
  }
}
