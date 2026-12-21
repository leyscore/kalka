import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'

import States from './examples/States.vue'

const meta: Meta = {
  title: 'Vue SDK/Primitives/BindableValue',
  component: States,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'A value that a variable can stand for: its binding state, what editing it does under each policy, a picker, and a NumberField inside.'
      }
    }
  }
}
export default meta

export const StateMatrix: StoryObj = {
  async play({ canvasElement, step }) {
    const canvas = within(canvasElement)
    const field = (name: string) => canvas.getByLabelText(name)

    /** Clicks a field and types a number in it. */
    async function enter(name: string, value: string) {
      await userEvent.click(field(name))
      const input = canvas.getByRole('spinbutton', { name })
      await userEvent.clear(input)
      await userEvent.type(input, `${value}{Enter}`)
      await expect(field(name)).toHaveAttribute('aria-valuenow', value)
    }

    await step('shows what is bound', async () => {
      await expect(field('Detach bound value')).toHaveAttribute('data-bound')
      await expect(field('Readonly bound value')).toHaveAttribute('data-bound')
      await expect(field('Mixed binding value')).toHaveAttribute('data-mixed')
    })

    await step('an edit follows the policy', async () => {
      await enter('Detach bound value', '32')
      await expect(field('Detach bound value')).toHaveAttribute('data-unbound')
      await enter('Edit bound variable', '40')
      await expect(field('Edit bound variable')).toHaveAttribute('data-bound')
      await userEvent.click(field('Readonly bound value'))
      await expect(canvasElement.querySelector('input')).toBeNull()
    })

    await step('the picker lists the variables', async () => {
      await userEvent.click(canvas.getByRole('button', { name: 'Choose binding' }))
      await expect(canvas.getByRole('button', { name: 'Space/md' })).toBeVisible()
    })
  }
}
