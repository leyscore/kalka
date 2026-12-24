import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'

import { stage } from '@/components/ui/story'

import AppCheckboxCard from './AppCheckboxCard.vue'

interface CheckboxCardArgs {
  modelValue: boolean
  label: string
  description?: string
  disabled?: boolean
}

const meta = {
  title: 'Design System/Inputs/Checkbox Card',
  component: AppCheckboxCard,
  args: {
    modelValue: false,
    label: 'Check designs against the brief',
    description:
      'After each change, an agent compares the frame with the brief and notes what differs.'
  },
  render: stage(
    { AppCheckboxCard },
    `
      <div class="flex w-80 max-w-full flex-col gap-2 bg-panel p-4">
        <AppCheckboxCard v-bind="args" v-model="on" />
        <p class="text-xs text-muted">{{ on ? 'On' : 'Off' }}</p>
      </div>
    `,
    (args) => ({ on: ref(args.modelValue) })
  )
} satisfies Meta<CheckboxCardArgs>

export default meta
type Story = StoryObj<typeof meta>

/** Clicking the label, not only the box, ticks it; the description is announced with it. */
export const Default: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement)
    const box = canvas.getByRole('checkbox', { name: args.label })
    await expect(box).toHaveAccessibleDescription(args.description ?? '')
    await userEvent.click(canvas.getByText(args.label))
    await expect(box).toBeChecked()
  }
}
export const WithoutDescription: Story = { args: { description: undefined } }
export const Disabled: Story = { args: { disabled: true } }
