import type { Meta, StoryObj } from '@storybook/vue3-vite'

import AppButton from '@/components/ui/button/AppButton.vue'
import type alertTheme from '@/theme/feedback/alert'

import AppAlert from './AppAlert.vue'

interface AlertArgs {
  heading: string
  description?: string
  tone?: keyof (typeof alertTheme)['variants']['tone']
}

const meta = {
  title: 'Design System/Feedback/Alert',
  component: AppAlert,
  args: {
    tone: 'info',
    heading: 'This document is read-only',
    description: 'It was shared with you to view. Duplicate it to make changes.'
  },
  render: (args) => ({
    components: { AppAlert },
    setup: () => ({ args }),
    template: '<div class="w-96 max-w-full"><AppAlert v-bind="args" /></div>'
  })
} satisfies Meta<AlertArgs>

export default meta
type Story = StoryObj<typeof meta>

export const Info: Story = {}
export const Success: Story = {
  args: { tone: 'success', heading: 'Library published', description: 'Three files now use it.' }
}
export const Warning: Story = {
  args: {
    tone: 'warning',
    heading: 'Two fonts are missing',
    description: 'Text set in them shows in a fallback until they are installed.'
  }
}
export const Error: Story = {
  args: {
    tone: 'error',
    heading: 'The folder could not be saved',
    description: 'Kalka has no permission to write there.'
  }
}

/** Actions sit under the text, for the step that fixes what the alert reports. */
export const WithActions: Story = {
  args: { tone: 'warning' },
  render: (args) => ({
    components: { AppAlert, AppButton },
    setup: () => ({ args }),
    template: `
      <div class="w-96 max-w-full">
        <AppAlert v-bind="args">
          <template #actions>
            <AppButton size="xs" variant="soft">Choose replacements</AppButton>
          </template>
        </AppAlert>
      </div>
    `
  })
}
