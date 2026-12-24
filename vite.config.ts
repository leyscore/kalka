import { resolve } from 'node:path'
import process from 'node:process'

import tailwindcss from '@tailwindcss/vite'
import vue from '@vitejs/plugin-vue'
import IconsResolver from 'unplugin-icons/resolver'
import Icons from 'unplugin-icons/vite'
import Components from 'unplugin-vue-components/vite'
import { defineConfig } from 'vite'

import { ensureBrandAssets } from '@kalka/brand-tools'
import { demoFixturePlugin, ensureDemoDocument } from '@kalka/demo-tools'

import packageJson from './package.json'
import { viteBuildTarget } from './src/app/shell/support/baseline'
import { createKalkaAliases } from './vite/aliases'
import {
  localAutomationRoute,
  localAutomationToken,
  kalkaAutomationPlugin
} from './vite/automation'
import { copyCanvasKitAssetsPlugin } from './vite/canvaskit-assets'
import { aiIconCollection } from './vite/icons'
import { latinChunksPlugin } from './vite/latin-chunks'
import { pageReaderPlugin } from './vite/page/reader'
import { kalkaPwaPlugin } from './vite/pwa'
import { rawMarkdownPlugin } from './vite/raw-markdown'
import { createDevServerOptions } from './vite/server'
import { startupChunkPlugin } from './vite/startup-chunk'
import { pageCapturePlugin } from './vite/web-capture-dev'

const host = process.env.TAURI_DEV_HOST
const automationRoute = localAutomationRoute(host)

export default defineConfig(async ({ command }) => {
  await Promise.all([
    ensureBrandAssets(['web']),
    ensureDemoDocument({ fixture: command === 'serve' })
  ])
  return {
    resolve: {
      alias: createKalkaAliases(__dirname)
    },
    define: {
      __KALKA_APP_VERSION__: JSON.stringify(packageJson.version),
      __KALKA_LOCAL_AUTOMATION_TOKEN__: JSON.stringify(localAutomationToken(command)),
      __KALKA_LOCAL_AUTOMATION_URL__: JSON.stringify(automationRoute.browserURL),
      __KALKA_LOCAL_AUTOMATION_HTTP_URL__: JSON.stringify(
        automationRoute.browserURL.replace(/^ws/, 'http')
      )
    },
    // Only tests import it, and late: found then, it would make Vite reload the page under them.
    optimizeDeps: { include: ['ai/test'] },
    plugins: [
      rawMarkdownPlugin(),
      copyCanvasKitAssetsPlugin(),
      tailwindcss(),
      Icons({ compiler: 'vue3', customCollections: { ai: aiIconCollection() } }),
      Components({ resolvers: [IconsResolver({ prefix: 'icon', customCollections: ['ai'] })] }),
      kalkaAutomationPlugin(command, host),
      demoFixturePlugin(__dirname),
      pageReaderPlugin(),
      pageCapturePlugin(),
      vue(),
      kalkaPwaPlugin(),
      startupChunkPlugin(),
      latinChunksPlugin()
    ],
    clearScreen: false,
    build: {
      // The oldest browsers Kalka opens in. This covers the syntax; a missing API stays missing.
      target: viteBuildTarget(),
      chunkSizeWarningLimit: 2500,
      rolldownOptions: {
        // The desktop Software Update window and the floating agent progress are pages of their own.
        input: {
          main: resolve(__dirname, 'index.html'),
          updater: resolve(__dirname, 'updater.html'),
          'agent-progress': resolve(__dirname, 'agent-progress.html')
        }
      }
    },
    server: createDevServerOptions(host, __dirname)
  }
})
