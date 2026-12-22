import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { ref } from 'vue'
import IconImage from '~icons/hugeicons/image-01'
import IconSettings from '~icons/hugeicons/settings-01'

import { stage } from '@/components/ui/story'

import AppTabsContent from './AppTabsContent.vue'
import AppTabsList from './AppTabsList.vue'
import AppTabsRoot from './AppTabsRoot.vue'
import AppTabsTrigger from './AppTabsTrigger.vue'

interface Setup {
  orientation?: 'horizontal' | 'vertical'
  activationMode?: 'automatic' | 'manual'
}

/** Settings as three tabs: one with a count, one that cannot be chosen, each with its page. */
const settings = (setup: Setup, general = 'General'): StoryObj => ({
  render: stage(
    { AppTabsContent, AppTabsList, AppTabsRoot, AppTabsTrigger },
    `<AppTabsRoot v-model="shown" v-bind="setup" class="h-64 max-w-xl bg-panel text-surface">
      <AppTabsList label="Settings">
        <AppTabsTrigger v-for="tab in tabs" :key="tab.value" :value="tab.value" :disabled="!tab.icon">
          <template v-if="tab.icon" #leading><component :is="tab.icon" class="size-3.5" /></template>
          {{ tab.label }}
          <template v-if="tab.count" #trailing><span class="rounded bg-accent px-1 text-white">{{ tab.count }}</span></template>
        </AppTabsTrigger>
      </AppTabsList>
      <AppTabsContent v-for="tab in tabs.filter((tab) => tab.page)" :key="tab.value" :value="tab.value" class="p-4">{{ tab.page }}</AppTabsContent>
    </AppTabsRoot>`,
    () => ({
      setup,
      shown: ref('general'),
      tabs: [
        { value: 'general', label: general, icon: IconSettings, page: 'General preferences' },
        { value: 'media', label: 'Media', icon: IconImage, count: 3, page: 'Media preferences' },
        { value: 'unavailable', label: 'Unavailable' }
      ]
    })
  )
})

export default { title: 'Design System/Navigation/Tabs' } satisfies Meta

export const Default: StoryObj = { name: 'Horizontal', ...settings({}) }
export const Vertical = settings({ orientation: 'vertical' })
/** A label wider than its tab is cut short rather than wrapped. */
export const ConstrainedLabels = settings({ orientation: 'vertical' }, '非常に長い一般設定のラベル')
export const ManualActivation = settings({ activationMode: 'manual' })
