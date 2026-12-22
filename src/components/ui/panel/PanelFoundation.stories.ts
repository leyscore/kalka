import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { expect, userEvent, within } from 'storybook/test'
import { computed, ref } from 'vue'
import IconAutoLayout from '~icons/hugeicons/layout-panel-top'

import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import { stage } from '@/components/ui/story'

import FieldStates from './examples/FieldStates.vue'
import PanelSection from './PanelSection.vue'

/** What a control's box measures in the properties panel, whatever its state. */
const ROW_HEIGHT = '24px'

const description =
  'What the properties panel is made of: sections, grids of labelled fields with a button at the end of the row, and fields that show mixed, bound and disabled values, all on 24px rows.'

export default {
  title: 'Design System/Layout/Panel Foundation',
  tags: ['autodocs'],
  parameters: { docs: { description: { component: description } } }
} satisfies Meta

const SELECTIONS = {
  frame: { section: 'Auto layout', text: 'Frame selection', removable: true },
  rectangle: { section: 'Layout', text: 'Rectangle selection', removable: false }
}

/** Swapping the selection swaps the section title and its action without a jump. */
export const SelectionTransition: StoryObj = {
  render: stage(
    { AppButton, IconAutoLayout, IconButton, PanelSection },
    `<div class="w-72 bg-panel text-surface">
      <AppButton @click="swap">Switch selection</AppButton>
      <PanelSection :label="shown.section">
        <template v-if="shown.removable" #actions>
          <IconButton label="Remove auto layout" active><IconAutoLayout class="size-3.5" /></IconButton>
        </template>
        <p class="text-xs text-muted">{{ shown.text }}</p>
      </PanelSection>
    </div>`,
    () => {
      const selected = ref<keyof typeof SELECTIONS>('rectangle')
      return {
        shown: computed(() => SELECTIONS[selected.value]),
        swap: () => (selected.value = selected.value === 'frame' ? 'rectangle' : 'frame')
      }
    }
  )
}

/** Every field state on one panel; each control must keep the 24px row height. */
export const StateMatrix: StoryObj = {
  render: stage({ FieldStates }, '<FieldStates />'),
  play: async ({ canvasElement }) => {
    const panel = within(canvasElement)
    const controls = canvasElement.querySelectorAll<HTMLElement>('[data-story-control]')
    await expect(controls).toHaveLength(7)
    for (const control of controls) await expect(control).toHaveStyle({ height: ROW_HEIGHT })
    await userEvent.click(panel.getByLabelText('Height'))
    await userEvent.hover(panel.getByLabelText('Width'))
  }
}
