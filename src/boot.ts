import { createHead } from '@unhead/vue/client'
import { createApp, nextTick } from 'vue'

import { createHeldScopePlugin, createRetainedScopePlugin } from '@kalka/vue'

import './app.css'
import { installDesignJSXSandbox } from '@/app/code/sandbox/install'
import { followComponentErrors } from '@/app/diagnostics/component-errors'
import { preloadFonts } from '@/app/editor/fonts'
import { installOffscreenLayout } from '@/app/editor/layout/offscreen'
import { appRuntimeConfig } from '@/app/runtime/config'
import { followTabFocus } from '@/app/shell/keyboard/tab-focus'
import { observeBootErrors } from '@/app/shell/support/boot'
import { reportBootFailure } from '@/app/shell/support/gate'
import { releaseBootSplash } from '@/app/shell/support/splash'
import { IS_TAURI } from '@/constants'

import App from './App.vue'
import router from './router'

/**
 * The installed web app works offline, and updates itself in the background. Inside a page of
 * another site nobody installs it, and what it keeps for offline use is some 35 MB per visitor.
 */
async function registerServiceWorker(): Promise<void> {
  const { registerSW } = await import('virtual:pwa-register')
  registerSW({ immediate: true })
}

/**
 * Starts the app. `main.ts` imports this module only once the support gate passed, so an engine
 * that cannot run the app never evaluates its bundle and still shows the gate's guidance.
 */
export async function boot(): Promise<void> {
  preloadFonts()
  installOffscreenLayout()
  installDesignJSXSandbox()
  followTabFocus()

  const app = createApp(App)
  const firstRender = observeBootErrors(app)
  for (const plugin of [createRetainedScopePlugin(), createHeldScopePlugin()]) app.use(plugin)
  app.use(createHead()).use(router).mount('#app')
  await router.isReady()
  await nextTick()
  performance.mark('kalka:mounted')

  const failure = firstRender.stop()
  if (failure) return reportBootFailure(failure.error)
  // Until now they were the start's, which has its own way to show them.
  followComponentErrors(app)
  void releaseBootSplash({ immediate: appRuntimeConfig.test })
  const embedded = window.parent !== window
  if (!IS_TAURI && !embedded) void registerServiceWorker()
}
