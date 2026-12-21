import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { TooltipProvider } from 'reka-ui'
import { expect, userEvent, within } from 'storybook/test'
import { ref } from 'vue'
import MoreIcon from '~icons/hugeicons/ellipsis'
import EyeIcon from '~icons/hugeicons/eye'
import LayoutPanelTopIcon from '~icons/hugeicons/layout-panel-top'
import LinkIcon from '~icons/hugeicons/link'
import RotateIcon from '~icons/hugeicons/rotate-ccw'
import SquareIcon from '~icons/hugeicons/square'

import AppButton from '@/components/ui/button/AppButton.vue'
import IconButton from '@/components/ui/button/IconButton.vue'
import AppInput from '@/components/ui/input/AppInput.vue'
import AppSelect from '@/components/ui/select/AppSelect.vue'
import SegmentedControl from '@/components/ui/select/SegmentedControl.vue'

import PanelFieldGroup from './PanelFieldGroup.vue'
import PanelGrid from './PanelGrid.vue'
import PanelHeader from './PanelHeader.vue'
import PanelSection from './PanelSection.vue'

const PANEL_HEIGHT = '24px'

function options(...labels: string[]) {
  return labels.map((label) => ({ value: label.toUpperCase(), label }))
}

const meta = {
  title: 'Design System/Layout/Panel Foundation',
  tags: ['autodocs'],
  parameters: {
    docs: {
      description: {
        component:
          'The 24px properties-panel foundation: strict grids, field groups, action rails, and semantic field states.'
      }
    }
  }
} satisfies Meta<typeof PanelSection>

export default meta
type Story = StoryObj<typeof meta>

/** Swapping the selection swaps the section title and its action without a jump. */
export const SelectionTransition: Story = {
  render: () => ({
    components: { AppButton, IconButton, LayoutPanelTopIcon, PanelSection },
    setup: () => ({ frame: ref(false) }),
    template: `
      <div class="w-72 bg-panel text-surface">
        <AppButton @click="frame = !frame">Switch selection</AppButton>
        <PanelSection :label="frame ? 'Auto layout' : 'Layout'">
          <template v-if="frame" #actions>
            <IconButton label="Remove auto layout" active>
              <LayoutPanelTopIcon class="size-3.5" />
            </IconButton>
          </template>
          <p class="text-xs text-muted">
            {{ frame ? 'Frame selection' : 'Rectangle selection' }}
          </p>
        </PanelSection>
      </div>
    `
  })
}

/** Every field state on one panel; each control must keep the 24px row height. */
export const StateMatrix: Story = {
  render: () => ({
    components: {
      AppInput,
      AppSelect,
      EyeIcon,
      IconButton,
      LinkIcon,
      MoreIcon,
      PanelFieldGroup,
      PanelGrid,
      PanelHeader,
      PanelSection,
      RotateIcon,
      SegmentedControl,
      SquareIcon,
      TooltipProvider
    },
    setup: () => ({
      fields: ref<Record<string, string | number>>({
        width: 320,
        height: 240,
        opacity: 'Mixed',
        bound: 'spacing/md',
        disabled: 16
      }),
      blendMode: ref('NORMAL'),
      alignment: ref('CENTER'),
      blendModes: options('Normal', 'Multiply', 'Screen'),
      alignments: options('Left', 'Center', 'Right')
    }),
    template: `
      <TooltipProvider>
        <div class="w-[320px] overflow-hidden rounded-lg border border-border bg-panel shadow-xl">
          <PanelHeader>
            <template #icon><SquareIcon class="size-3.5" /></template>
            <span role="heading" aria-level="2">Rectangle</span>
            <template #actions>
              <IconButton label="Selection actions"><MoreIcon class="size-3.5" /></IconButton>
            </template>
          </PanelHeader>

          <PanelSection label="Layout">
            <template #actions>
              <IconButton label="Reset layout"><RotateIcon class="size-3.5" /></IconButton>
            </template>
            <PanelGrid :columns="2">
              <PanelFieldGroup label="Width">
                <AppInput v-model="fields.width" tone="panel" size="xs" data-story-control data-state="idle" aria-label="Width" />
              </PanelFieldGroup>
              <PanelFieldGroup label="Height">
                <AppInput v-model="fields.height" tone="panel" size="xs" data-story-control data-state="focus" aria-label="Height" />
              </PanelFieldGroup>
              <template #actions>
                <IconButton label="Constrain proportions" size="md"><LinkIcon class="size-3.5" /></IconButton>
              </template>
            </PanelGrid>
          </PanelSection>

          <PanelSection label="Appearance">
            <PanelGrid :columns="2">
              <PanelFieldGroup label="Blend mode">
                <AppSelect v-model="blendMode" :options="blendModes" data-story-control label="Blend mode" />
              </PanelFieldGroup>
              <PanelFieldGroup label="Opacity">
                <AppInput v-model="fields.opacity" tone="panel" size="xs" state="mixed" readonly data-story-control aria-label="Mixed opacity" />
              </PanelFieldGroup>
              <template #actions>
                <IconButton label="Toggle visibility"><EyeIcon class="size-3.5" /></IconButton>
              </template>
            </PanelGrid>
          </PanelSection>

          <PanelSection label="States">
            <div class="grid grid-cols-2 gap-1.5">
              <PanelFieldGroup label="Bound">
                <AppInput v-model="fields.bound" tone="panel" size="xs" state="bound" readonly data-story-control aria-label="Bound value" />
              </PanelFieldGroup>
              <PanelFieldGroup label="Disabled">
                <AppInput v-model="fields.disabled" tone="panel" size="xs" disabled data-story-control aria-label="Disabled value" />
              </PanelFieldGroup>
              <PanelFieldGroup label="Alignment" class="col-span-2">
                <SegmentedControl v-model="alignment" class="w-full" :options="alignments" label="Alignment" data-story-control />
              </PanelFieldGroup>
            </div>
          </PanelSection>
        </div>
      </TooltipProvider>
    `
  }),
  play: async ({ canvasElement }) => {
    const story = within(canvasElement)
    for (const control of canvasElement.querySelectorAll<HTMLElement>('[data-story-control]')) {
      await expect(control).toHaveStyle({ height: PANEL_HEIGHT })
    }
    await userEvent.click(story.getByLabelText('Height'))
    await userEvent.hover(story.getByLabelText('Width'))
  }
}
