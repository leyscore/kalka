import type { Meta, StoryObj } from '@storybook/vue3-vite'
import IconShare from '~icons/hugeicons/share-01'
import IconUndo from '~icons/hugeicons/undo-02'

import HudButton from '@/components/mobile-hud/HudButton.vue'

const meta: Meta = { title: 'App/Editor/Mobile HUD/Actions' }
export default meta

export const Default: StoryObj = {
  render: () => ({
    components: { HudButton, IconShare, IconUndo },
    template: `
      <div class="flex items-center gap-2 bg-canvas p-6">
        <HudButton icon-only label="Undo"><IconUndo class="size-3.5" /></HudButton>
        <HudButton label="Share">
          <template #leading><IconShare class="size-3.5" /></template>
        </HudButton>
        <HudButton icon-only disabled label="Unavailable undo">
          <IconUndo class="size-3.5" />
        </HudButton>
      </div>`
  })
}
