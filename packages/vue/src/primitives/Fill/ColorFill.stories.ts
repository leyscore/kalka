import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'

import States from './examples/States.vue'

const meta: Meta = {
  title: 'Vue SDK/Primitives/Color and Fill',
  component: States,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'What a fill is and turns into, swatches that show the variable a color is bound to, and the slider of one OkHCL channel.'
      }
    }
  }
}
export default meta

export const StateMatrix: StoryObj = {
  async play({ canvasElement, step }) {
    const canvas = within(canvasElement)
    const swatch = (name: string) => canvas.getByRole('img', { name })

    await step('swatches tell what they show', async () => {
      await expect(swatch('Transparent fill')).toHaveAttribute('data-transparent')
      await expect(swatch('Bound token fill')).toHaveAttribute('data-bound')
    })

    await step('a solid fill turns into a gradient', async () => {
      await userEvent.click(canvas.getByRole('button', { name: 'Gradient' }))
      await expect(swatch('Editable fill')).toHaveAttribute('data-fill-category', 'GRADIENT')
    })

    await step('the slider goes to its ends with the keyboard', async () => {
      const chroma = canvas.getByRole('slider', { name: 'Chroma' })
      await userEvent.click(chroma)
      for (const [key, value] of [
        ['{End}', '0.4'],
        ['{Home}', '0']
      ]) {
        await userEvent.keyboard(key)
        await expect(chroma).toHaveAttribute('aria-valuenow', value)
      }
    })
  }
}
