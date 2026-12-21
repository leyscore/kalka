import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'
import IconImage from '~icons/hugeicons/image-01'
import IconSettings from '~icons/hugeicons/settings-01'

import AppTabsContent from './AppTabsContent.vue'
import AppTabsList from './AppTabsList.vue'
import AppTabsRoot from './AppTabsRoot.vue'
import AppTabsTrigger from './AppTabsTrigger.vue'

interface TabsArgs {
  orientation: 'horizontal' | 'vertical'
  activationMode: 'automatic' | 'manual'
  constrained: boolean
}

const meta = {
  title: 'Design System/Navigation/Tabs',
  args: { orientation: 'horizontal', activationMode: 'automatic', constrained: false },
  render: (args: TabsArgs) => ({
    components: {
      AppTabsRoot,
      AppTabsList,
      AppTabsTrigger,
      AppTabsContent,
      IconSettings,
      IconImage
    },
    setup: () => ({
      args,
      selected: ref('general'),
      generalLabel: args.constrained ? '非常に長い一般設定のラベル' : 'General'
    }),
    template: `
      <AppTabsRoot v-model="selected" :orientation="args.orientation" :activation-mode="args.activationMode" class="h-64 max-w-xl bg-panel text-surface">
        <AppTabsList label="Settings">
          <AppTabsTrigger value="general">
            <template #leading><IconSettings class="size-3.5" /></template>
            {{ generalLabel }}
          </AppTabsTrigger>
          <AppTabsTrigger value="media">
            <template #leading><IconImage class="size-3.5" /></template>
            Media
            <template #trailing><span class="rounded bg-accent px-1 text-white">3</span></template>
          </AppTabsTrigger>
          <AppTabsTrigger value="unavailable" disabled>Unavailable</AppTabsTrigger>
        </AppTabsList>
        <AppTabsContent value="general" class="p-4">General preferences</AppTabsContent>
        <AppTabsContent value="media" class="p-4">Media preferences</AppTabsContent>
      </AppTabsRoot>
    `
  })
} satisfies Meta<TabsArgs>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = { name: 'Horizontal' }

export const Vertical: Story = { args: { orientation: 'vertical' } }

export const ConstrainedLabels: Story = { args: { orientation: 'vertical', constrained: true } }

export const ManualActivation: Story = { args: { activationMode: 'manual' } }
