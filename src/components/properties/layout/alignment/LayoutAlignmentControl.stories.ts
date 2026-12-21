import type { Meta, StoryObj } from '@storybook/vue3-vite'
import { computed, shallowRef } from 'vue'

import LayoutAlignmentControl from './LayoutAlignmentControl.vue'

const PLACES = ['MIN', 'CENTER', 'MAX'] as const
const NAMES = [
  ['Top left', 'Top center', 'Top right'],
  ['Middle left', 'Middle center', 'Middle right'],
  ['Bottom left', 'Bottom center', 'Bottom right']
]

type Place = (typeof PLACES)[number]

/** The nine places on their own, with the picked one filled in. */
export const Default: StoryObj = {
  render: () => ({
    components: { LayoutAlignmentControl },
    setup() {
      const picked = shallowRef<{ primary: Place; counter: Place }>({
        primary: 'MIN',
        counter: 'MIN'
      })
      const cells = computed(() =>
        NAMES.flatMap((names, row) =>
          names.map((label, column) => {
            const place = { primary: PLACES[column], counter: PLACES[row] }
            const { counter, primary } = picked.value
            return {
              ...place,
              label,
              active: place.primary === primary && place.counter === counter
            }
          })
        )
      )
      return { cells, picked }
    },
    template: `
      <div class="bg-panel p-4">
        <LayoutAlignmentControl
          label="Alignment"
          :cells="cells"
          @select="(primary, counter) => (picked = { primary, counter })"
        />
      </div>`
  })
}

export default { title: 'App/Editor/Properties/Layout Alignment' } satisfies Meta
