import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import { stage } from '@/components/ui/story'

import AppCheckRow from './AppCheckRow.vue'

const meta = {
  title: 'Design System/Inputs/Check Row',
  component: AppCheckRow,
  args: { modelValue: false, label: 'Clip content' },
  render: stage(
    { AppCheckRow },
    '<div class="w-64 bg-panel p-4"><AppCheckRow v-bind="args" v-model="on" /></div>',
    (args) => ({ on: ref(args.modelValue) })
  )
} satisfies Meta<{ modelValue: boolean; label: string }>

export default meta
type Story = StoryObj<typeof meta>

/** Clicking the words, not only the box, ticks it. */
export const Default: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    await userEvent.click(canvas.getByText(args.label))
    await expect(canvas.getByRole('checkbox', { name: args.label })).toBeChecked()
  }
}
export const Checked: Story = { args: { modelValue: true } }
