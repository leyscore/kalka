import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, waitFor, within } from 'storybook/test'

import States from './examples/States.vue'

const description =
  'App-private binding skins for quiet fields, variable identity pills, hover affordances, and the variable picker.'

export default {
  title: 'App/Editor/Properties/Binding Field',
  component: States,
  tags: ['autodocs'],
  parameters: { docs: { description: { component: description } } }
} satisfies Meta

/** Left as it opens, for the end-to-end test that creates and detaches a variable. */
export const PickerActions: StoryObj = {}

export const StateMatrix: StoryObj = {
  play: async ({ canvas, canvasElement, step }) => {
    // Read again each time: a field is drawn anew when it goes from its pill to its number.
    const field = (name: string) => canvas.getByLabelText(`${name} field`)
    const page = within(canvasElement.ownerDocument.body)

    await step('Typing detaches the variable, and Escape brings it back', async () => {
      await expect(field('Detach bound')).toHaveAttribute('data-bound')
      await userEvent.click(field('Detach bound'))
      const number = canvas.getByRole('spinbutton', { name: 'Detach bound field' })
      await expect(number).toBeVisible()
      await expect(field('Detach bound')).toHaveAttribute('data-bound')

      await userEvent.clear(number)
      await userEvent.type(number, '32')
      await expect(field('Detach bound')).not.toHaveAttribute('data-bound')
      await userEvent.keyboard('{Escape}')
      await expect(field('Detach bound')).toHaveAttribute('data-bound')
    })

    await step('The keyboard alone finds and applies a variable', async () => {
      await userEvent.click(
        within(field('Unbound')).getByRole('button', { name: 'Apply variable' })
      )
      const search = page.getByPlaceholderText('Search variables')
      await waitFor(() => expect(search).toBeVisible())
      await userEvent.type(search, 'lg{ArrowDown}{Enter}')
      await expect(field('Unbound')).toHaveAttribute('data-bound')
    })
  }
}
