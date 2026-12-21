import type { Meta, StoryObj } from '@storybook/vue3-vite'
import IconPuzzle from '~icons/hugeicons/puzzle'

import AppButton from '@/components/ui/button/AppButton.vue'
import type placeholderTheme from '@/theme/feedback/placeholder'

import AppPlaceholder from './AppPlaceholder.vue'

interface PlaceholderArgs {
  label: string
  description?: string
  fill?: boolean
  size?: keyof (typeof placeholderTheme)['variants']['size']
}

const meta = {
  title: 'Design System/Feedback/Placeholder',
  component: AppPlaceholder,
  args: {
    label: 'No components yet',
    description: 'Turn a frame into a component to reuse it across pages.',
    size: 'panel'
  },
  render: (args) => ({
    components: { AppPlaceholder, AppButton, IconPuzzle },
    setup: () => ({ args }),
    template: `
      <div class="flex h-72 w-full bg-app text-surface">
        <AppPlaceholder v-bind="args">
          <template #icon><IconPuzzle class="size-5" /></template>
          <template #action>
            <AppButton color="primary" variant="solid">Create component</AppButton>
          </template>
        </AppPlaceholder>
      </div>
    `
  })
} satisfies Meta<PlaceholderArgs>

export default meta
type Story = StoryObj<typeof meta>

export const Panel: Story = {}

/** In a list that found nothing: one quiet line, no icon space reserved. */
export const Compact: Story = {
  args: { label: 'Nothing matches', description: undefined, fill: false, size: 'compact' }
}
