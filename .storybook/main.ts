import type { StorybookConfig } from '@storybook/vue3-vite'
import type { PluginOption } from 'vite'

import { ensureBrandAssets } from '@kalka/brand-tools'

await ensureBrandAssets(['web'])

/** Parts of the app's build that stories do without: agents' server and the offline copy. */
const APP_ONLY = /^(?:kalka-automation|vite-plugin-pwa)/

/** Leaves the app's own plugins out, however deep in the lists plugins come in. */
function withoutAppOnly(plugins: PluginOption[]): PluginOption[] {
  return plugins.flatMap((plugin) => {
    if (Array.isArray(plugin)) return withoutAppOnly(plugin)
    const isLeftOut = plugin && 'name' in plugin && APP_ONLY.test(plugin.name)
    return isLeftOut ? [] : [plugin]
  })
}

export default {
  framework: { name: '@storybook/vue3-vite', options: { docgen: false } },
  addons: ['docs', 'a11y', 'themes'].map((name) => `@storybook/addon-${name}`),
  stories: ['src', 'packages/vue/src'].map((folder) => `../${folder}/**/*.stories.@(js|ts)`),
  staticDirs: ['../public'],
  viteFinal: (vite) => ({ ...vite, plugins: withoutAppOnly(vite.plugins ?? []) })
} satisfies StorybookConfig
