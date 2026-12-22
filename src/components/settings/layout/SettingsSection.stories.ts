import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'

import SettingsGroup from './SettingsGroup.vue'
import SettingsRow from './SettingsRow.vue'
import SettingsSection from './SettingsSection.vue'
import SettingsSwitch from './SettingsSwitch.vue'

interface Args {
  title: string
  description?: string
  action?: string
}

/** A titled part of a page: a card of settings, sometimes explained, sometimes with a button. */
const meta = {
  title: 'App/Settings/Layout/Section',
  args: { title: 'Recovery' },
  render: (args) => ({
    components: { AppButton, SettingsGroup, SettingsRow, SettingsSection, SettingsSwitch },
    setup: () => ({ args, keep: ref(true) }),
    template: `
      <SettingsSection class="max-w-xl">
        <template #title>{{ args.title }}</template>
        <template v-if="args.description" #description>{{ args.description }}</template>
        <template v-if="args.action" #actions>
          <AppButton variant="outline">{{ args.action }}</AppButton>
        </template>
        <SettingsGroup>
          <SettingsSwitch
            v-model="keep"
            label="Preserve unsaved work"
            description="Keep local recovery copies of your documents."
          />
          <SettingsRow label="Copies kept" description="The oldest one makes room for the next.">
            20
          </SettingsRow>
        </SettingsGroup>
      </SettingsSection>`
  })
} satisfies Meta<Args>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
export const WithDescription: Story = {
  args: { description: 'Restore your documents after an unexpected shutdown.' }
}
export const WithAction: Story = { args: { action: 'Configure' } }
