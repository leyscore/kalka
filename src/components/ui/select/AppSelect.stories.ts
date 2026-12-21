import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { computed, ref } from 'vue'

import AppButton from '@/components/ui/button/AppButton.vue'

import AppSelect from './AppSelect.vue'

const meta = {
  title: 'Design System/Selection/Select',
  render: () => ({
    components: { AppSelect, AppButton },
    setup() {
      const french = ref(false)
      const units = computed(() => [
        { value: 'px', label: 'Pixels' },
        { value: 'percent', label: french.value ? 'Pourcentage' : 'Percent' },
        { value: 'auto', label: french.value ? 'Automatique' : 'Auto' }
      ])
      return { french, unit: ref('percent'), units }
    },
    template: `
      <div class="flex w-64 flex-col gap-4">
        <AppSelect v-model="unit" :options="units" label="Width unit" />
        <AppButton variant="outline" @click="french = !french">Switch language</AppButton>
      </div>`
  })
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

/** Option labels can change while the select is on screen, such as when the language changes. */
export const ReactiveLabels: Story = {}

/**
 * With `preview`, an option hovered or focused in the open list is tried out first; the check
 * stays on the chosen option, and closing or choosing ends the preview.
 */
export const HoverPreview: Story = {
  render: () => ({
    components: { AppSelect },
    setup() {
      const trying = ref<string | null>(null)
      return {
        blend: ref('normal'),
        trying,
        modes: [
          { value: 'normal', label: 'Normal' },
          { value: 'overlay', label: 'Overlay' },
          { value: 'difference', label: 'Difference' }
        ],
        preview: (value: string | null) => (trying.value = value)
      }
    },
    template: `
      <div class="flex w-64 flex-col gap-3">
        <AppSelect v-model="blend" :options="modes" label="Blend mode" :preview="preview" />
        <p class="m-0 text-xs text-muted">Blend: {{ blend }}, trying: {{ trying ?? 'none' }}</p>
      </div>`
  })
}
