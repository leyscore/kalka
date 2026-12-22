import type { StoryObj } from '@storybook/vue3-vite'

import type { BrandArtwork, BrandGround } from './artwork'
import BrandMark from './BrandMark.vue'

export default { title: 'App/Brand/Mark', component: BrandMark }

/** One drawing at a size, on the ground it is made for. */
function drawing(
  variant: BrandArtwork,
  size: string,
  dark?: { ground: string }
): StoryObj<{ variant: BrandArtwork; appearance: BrandGround; class: string }> {
  const appearance = dark ? 'dark' : 'light'
  return {
    args: { variant, appearance, class: size },
    decorators: dark
      ? [() => ({ template: `<div class="${dark.ground} p-8"><story /></div>` })]
      : []
  }
}

export const Mark = drawing('mark', 'size-32')
export const Micro = drawing('micro', 'size-4')
export const Monochrome = drawing('mono', 'size-32')
export const AppIcon = drawing('app-icon', 'size-32')
export const AppIconDark = drawing('app-icon', 'size-32', { ground: 'bg-neutral-800' })
export const Dark = drawing('mark', 'size-32', { ground: 'bg-gray-950' })
