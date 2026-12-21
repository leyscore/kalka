import type { Meta, StoryObj } from '@storybook/vue3-vite'

import AppBanner from './AppBanner.vue'

const meta = {
  title: 'Design System/Feedback/Banner',
  component: AppBanner,
  parameters: { layout: 'fullscreen' }
} satisfies Meta<typeof AppBanner>

export default meta
type Story = StoryObj<typeof meta>

/** With a storage key the banner can be closed, and stays closed on this device. */
export const Dismissible: Story = {
  render: () => ({
    components: { AppBanner },
    template: `
      <AppBanner storage-key="storybook:banner:wide-gamut">
        Your screen shows sRGB only, so Display P3 colors are previewed in the nearest sRGB color.
        <template #dismiss>Got it</template>
      </AppBanner>
    `
  })
}

export const Persistent: Story = {
  render: () => ({
    components: { AppBanner },
    template:
      '<AppBanner>You are offline. Edits are kept here and sent once you reconnect.</AppBanner>'
  })
}
