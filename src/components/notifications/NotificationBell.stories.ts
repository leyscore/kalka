import type { Meta, StoryObj } from '@storybook/vue3-vite'

import { toast } from '@/app/shell/ui'

import NotificationBell from './NotificationBell.vue'

const meta = {
  title: 'Shell/Notification bell',
  component: NotificationBell,
  render: () => ({
    components: { NotificationBell },
    template: '<div class="flex justify-end p-4"><NotificationBell /></div>'
  })
} satisfies Meta<typeof NotificationBell>

export default meta
type Story = StoryObj<typeof meta>

export const Empty: Story = {
  beforeEach: () => toast.clearHistory()
}

/** An offer still waiting for an answer, a done task and a warning, two of them unread. */
export const WithNotifications: Story = {
  beforeEach: () => {
    toast.clearHistory()
    toast.info('Link copied to clipboard.')
    toast.markAllRead()
    toast.warning('2 fonts are missing on this computer.')
    toast.notify({
      heading: 'Make the design system of ledgerly.com?',
      message: 'Its colors, type, spacing and components become variables, styles and components.',
      actions: [
        { label: 'Make design system', primary: true, run: () => toast.info('Design system made.') }
      ]
    })
  }
}
