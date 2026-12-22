import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import PresetNumberField from './PresetNumberField.vue'

const LABEL = 'Steps allowed per message'
const CUSTOM = 'Custom…'
const RANGE = 'Pick a whole number between 1 and 1000.'

interface PresetArgs {
  presets: number[]
  min: number
  max: number
  label: string
  customLabel: string
  rangeMessage: string
  initial: number
}

const FIELD = `
  <PresetNumberField
    v-model:number="value"
    :presets="args.presets"
    :min="args.min"
    :max="args.max"
    :label="args.label"
    :custom-label="args.customLabel"
    :range-message="args.rangeMessage"
    __EXTRA__
  />`

/** Renders the field inside a panel, followed by `below` (markup bound to `value`). */
function showcase(
  below: string,
  extra = '',
  frame = 'flex max-w-md flex-col gap-2 bg-panel p-4 text-surface'
) {
  return (args: PresetArgs) => ({
    components: { PresetNumberField },
    setup: () => ({ args, value: ref(args.initial) }),
    template: `<div class="${frame}">${FIELD.replace('__EXTRA__', extra)}${below}</div>`
  })
}

const meta = {
  title: 'Design System/Inputs/Preset Number',
  args: {
    presets: [25, 50, 100, 200],
    min: 1,
    max: 1000,
    label: LABEL,
    customLabel: CUSTOM,
    rangeMessage: RANGE,
    initial: 50
  },
  render: showcase(
    '<p data-testid="committed" class="text-xs text-muted">Committed value: {{ value }}</p>'
  )
} satisfies Meta<PresetArgs>

export default meta
type Story = StoryObj<typeof meta>

/** Opens the preset list, picks the custom entry and returns the revealed field. */
async function openCustomField(canvasElement: HTMLElement) {
  const story = within(canvasElement)
  await userEvent.click(story.getByRole('combobox', { name: LABEL }))
  await userEvent.click(within(document.body).getByRole('option', { name: CUSTOM }))
  return story.getByRole('spinbutton', { name: `${LABEL}: ${CUSTOM}` })
}

export const PresetSelected: Story = {}

export const CustomSelected: Story = { args: { initial: 137 } }

export const Disabled: Story = {
  render: showcase('', 'disabled', 'max-w-md bg-panel p-4 text-surface')
}

/** The custom entry reveals a number field that starts from the current value. */
export const RevealsCustomField: Story = {
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('spinbutton', { name: LABEL })).toBeNull()
    await expect(await openCustomField(canvasElement)).toHaveValue(50)
  }
}

/** A draft outside the range shows the message and keeps the last committed value. */
export const RejectsOutOfRange: Story = {
  play: async ({ canvasElement }) => {
    const story = within(canvasElement)
    const field = await openCustomField(canvasElement)
    await userEvent.clear(field)
    await userEvent.type(field, '0')
    await userEvent.tab()
    await expect(field).toHaveAttribute('aria-invalid', 'true')
    await expect(story.getByText(RANGE)).toBeVisible()
    await expect(story.getByTestId('committed')).toHaveTextContent('Committed value: 50')
  }
}

/** Setting a value that is not a preset from outside switches to the custom field. */
export const FollowsExternalValue: Story = {
  render: showcase('<button type="button" @click="value = 137">Set externally</button>'),
  play: async ({ canvasElement }) => {
    const story = within(canvasElement)
    await expect(story.queryByRole('spinbutton')).toBeNull()
    await userEvent.click(story.getByRole('button', { name: 'Set externally' }))
    await expect(story.getByRole('spinbutton', { name: `${LABEL}: ${CUSTOM}` })).toHaveValue(137)
  }
}

/** Enter commits a valid custom value back to the owner. */
export const CommitsCustomValue: Story = {
  play: async ({ canvasElement }) => {
    const field = await openCustomField(canvasElement)
    await userEvent.clear(field)
    await userEvent.type(field, '137{Enter}')
    await expect(field).toHaveAttribute('aria-invalid', 'false')
    await expect(within(canvasElement).getByTestId('committed')).toHaveTextContent(
      'Committed value: 137'
    )
  }
}
