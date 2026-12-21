import type { Meta, StoryObj } from '@storybook/vue3-vite'

import type progressTheme from '@/theme/feedback/progress'

import AppProgress from './AppProgress.vue'
import type { ProgressAmount } from './progress'

interface ProgressArgs {
  amount: ProgressAmount
  label?: string
  tone?: keyof (typeof progressTheme)['variants']['tone']
}

const meta = {
  title: 'Design System/Feedback/Progress',
  component: AppProgress,
  args: { amount: { value: 3, max: 8 }, label: 'Exporting 3 of 8 frames' },
  render: (args) => ({
    components: { AppProgress },
    setup: () => ({ args }),
    template: '<div class="w-72 bg-panel p-4"><AppProgress v-bind="args" /></div>'
  })
} satisfies Meta<ProgressArgs>

export default meta
type Story = StoryObj<typeof meta>

export const Determinate: Story = {}

/** Without a total the bar pulses instead of claiming a share. */
export const Indeterminate: Story = { args: { amount: {}, label: 'Reading the file' } }

/** On a colored surface the bar takes the text color. */
export const OnColouredSurface: Story = {
  args: { tone: 'current' },
  render: (args) => ({
    components: { AppProgress },
    setup: () => ({ args }),
    template:
      '<div class="w-72 rounded-md bg-accent p-3 text-white"><AppProgress v-bind="args" /></div>'
  })
}
