import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'

import States from './examples/States.vue'

const meta: Meta = {
  title: 'Vue SDK/Primitives/Property Primitives',
  component: States,
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'What a property panel is made of, without styles: sections, segmented controls, and typed lists of fills, strokes or effects.'
      }
    }
  }
}
export default meta

export const StateMatrix: StoryObj = {
  async play({ canvasElement, step }) {
    const canvas = within(canvasElement)
    const button = (name: string) => canvas.getByRole('button', { name })

    await step('a section stays open when its title is clicked, as in Figma', async () => {
      await userEvent.click(canvas.getByText('Layer', { exact: true }))
      await expect(canvas.getByText('Section content')).toBeVisible()
    })

    await step('an empty section offers its first item', async () => {
      await userEvent.click(button('Add first effect'))
      await expect(canvas.getByText('Drop shadow')).toBeVisible()
    })

    await step('one segment is on, by pointer or keyboard', async () => {
      await userEvent.click(button('center'))
      await expect(button('center')).toHaveAttribute('data-state', 'on')
      await userEvent.keyboard('{ArrowRight}{Enter}')
      await expect(button('right')).toHaveAttribute('data-state', 'on')
    })

    await step('segments can also be plain actions', async () => {
      await userEvent.click(button('rotate-90'))
      await expect(canvas.getByText('Action: rotate-90')).toBeVisible()
    })

    await step('a list shows, hides and adds items', async () => {
      const second = canvas.getByText('Fill 2').closest('[data-slot="item"]')
      await expect(second).toHaveAttribute('data-hidden')
      await userEvent.click(button('Show'))
      await expect(second).not.toHaveAttribute('data-hidden')
      await userEvent.click(button('Add fill'))
      await expect(canvas.getByText('Fill 3')).toBeVisible()
    })
  }
}
