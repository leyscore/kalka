import type { Meta, StoryObj } from '@storybook/vue3-vite'
import IconDelete from '~icons/hugeicons/delete-02'
import IconShare from '~icons/hugeicons/share-08'

import type {
  AppButtonColor,
  AppButtonShape,
  AppButtonSize,
  AppButtonVariant
} from '@/theme/button/button'

import AppButton from './AppButton.vue'

const COLORS = ['neutral', 'primary', 'error'] as const
const VARIANTS = ['solid', 'outline', 'soft', 'subtle', 'ghost', 'link'] as const

interface ButtonArgs {
  color: AppButtonColor
  variant: AppButtonVariant
  size: AppButtonSize
  shape: AppButtonShape
  disabled: boolean
  loading: boolean
}

/** Three buttons as an editor toolbar would hold them, all taking the story's controls. */
const meta = {
  title: 'Design System/Actions/Button',
  component: AppButton,
  args: {
    color: 'neutral',
    variant: 'ghost',
    size: 'sm',
    shape: 'rounded',
    disabled: false,
    loading: false
  },
  argTypes: {
    color: { control: 'inline-radio', options: COLORS },
    variant: { control: 'select', options: VARIANTS }
  },
  render: (args) => ({
    components: { AppButton, IconDelete, IconShare },
    setup: () => ({ args }),
    template: `
      <div class="flex min-h-40 flex-wrap items-center gap-3 bg-app p-6 text-surface">
        <AppButton v-bind="args">
          <template #leading><IconShare /></template>
          Share link
        </AppButton>
        <AppButton v-bind="args" color="primary" variant="solid">Export frame</AppButton>
        <AppButton v-bind="args" color="error">
          <template #leading><IconDelete /></template>
          Delete page
        </AppButton>
      </div>
    `
  })
} satisfies Meta<ButtonArgs>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}
export const Solid: Story = { args: { color: 'primary', variant: 'solid' } }
export const Outline: Story = { args: { variant: 'outline' } }
export const Error: Story = { args: { color: 'error' } }
export const Link: Story = { args: { color: 'primary', variant: 'link' } }
export const Disabled: Story = { args: { disabled: true } }
/** A spinner replaces the leading icon and presses are ignored until the work ends. */
export const Loading: Story = { args: { loading: true } }

/** Every color in every variant, with a disabled solid button closing each row. */
export const ColorMatrix: Story = {
  render: () => ({
    components: { AppButton },
    setup: () => ({ colors: COLORS, variants: VARIANTS }),
    template: `
      <div class="flex flex-col gap-4 bg-panel p-6 text-surface">
        <div v-for="color in colors" :key="color" class="flex flex-wrap items-center gap-3">
          <AppButton v-for="variant in variants" :key="variant" :color="color" :variant="variant">
            {{ color }} {{ variant }}
          </AppButton>
          <AppButton :color="color" variant="solid" disabled>Disabled</AppButton>
        </div>
      </div>
    `
  })
}

/** A short CJK label stays on one line in a narrow button; a wrapping one opts in through `ui`. */
export const ConstrainedLabels: Story = {
  render: () => ({
    components: { AppButton },
    template: `
      <div class="flex w-64 flex-col gap-3 bg-panel p-4 text-surface">
        <AppButton variant="outline" :ui="{ base: 'w-16' }">保存设置</AppButton>
        <AppButton variant="outline" :ui="{ base: 'h-auto w-32 whitespace-normal py-2' }">
          A deliberately wrapping action label
        </AppButton>
      </div>
    `
  })
}

export const Sizes: Story = {
  render: () => ({
    components: { AppButton },
    setup: () => ({ sizes: ['xs', 'sm', 'md', 'lg'] }),
    template: `
      <div class="flex items-center gap-3 bg-app p-6 text-surface">
        <AppButton v-for="size in sizes" :key="size" :size="size" variant="soft">{{ size }}</AppButton>
      </div>
    `
  })
}
