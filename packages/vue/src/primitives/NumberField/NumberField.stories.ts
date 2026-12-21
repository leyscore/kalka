import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'

import States from './examples/States.vue'

const meta: Meta = {
  title: 'Vue SDK/Primitives/NumberField',
  component: States,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'A number that is typed, worked out from an expression, dragged or stepped, with its mixed, disabled and bound states.'
      }
    }
  }
}
export default meta

/** Opens the text field of the interactive example. */
async function open(canvasElement: HTMLElement) {
  const field = within(canvasElement).getByLabelText('Interactive number field')
  await userEvent.click(field)
  return { field, input: within(field).getByRole('spinbutton') }
}

export const StateMatrix: StoryObj = {
  async play({ canvasElement, step }) {
    await step('works out an expression', async () => {
      const { field, input } = await open(canvasElement)
      await expect(field).toHaveStyle({ height: '26px' })
      await userEvent.clear(input)
      await userEvent.type(input, '12*8+4{Enter}')
      await expect(field).toHaveAttribute('aria-valuenow', '100')
    })

    await step('marks each state for its theme', async () => {
      for (const state of ['Mixed', 'Disabled', 'Bound']) {
        const field = within(canvasElement).getByLabelText(`${state} number field`)
        await expect(field).toHaveAttribute(`data-${state.toLowerCase()}`)
      }
    })
  }
}

export const Editing: StoryObj = {
  async play({ canvasElement }) {
    const { input } = await open(canvasElement)
    await expect(input).toBeVisible()
  }
}
