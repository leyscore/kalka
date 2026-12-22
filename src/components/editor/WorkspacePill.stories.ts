import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'

import WorkspacePillEvents from '@/components/editor/examples/WorkspacePillEvents.vue'

const DESCRIPTION =
  'The pill of the canvas-only layout. Hiding the UI shows the way back to the panels; preview says so, resets the controls, and leaves preview.'

const meta: Meta = {
  title: 'App/Editor/Workspace Pill',
  component: WorkspacePillEvents,
  parameters: { docs: { description: { component: DESCRIPTION } } }
}
export default meta

export const States: StoryObj = {}

export const ResetAndLeave: StoryObj = {
  async play({ canvasElement }) {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByRole('button', { name: 'Reset' }))
    await userEvent.click(canvas.getByRole('button', { name: /Leave preview/ }))
    await expect(await canvas.findByText('leave')).toBeVisible()
  }
}
