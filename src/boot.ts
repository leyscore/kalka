import { createHead } from '@unhead/vue/client'
import { createApp, nextTick, type App as VueApp } from 'vue'

import { createHeldScopePlugin, createRetainedScopePlugin } from '@kalka/vue'

import './app.css'
import { installDesignJSXSandbox } from '@/app/code/sandbox/install'
import { recordRuntimeError } from '@/app/diagnostics'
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

/** Component errors after the start reach only Vue's handler, not the window: keep them traceable. */
function recordComponentErrors({ config }: VueApp): void {
  config.errorHandler = (error, _instance, info) => {
    recordRuntimeError(error, 'vue', info)
    console.error(error)
  }
}

/** The installed web app works offline, and updates itself in the background. */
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
  recordComponentErrors(app)
  void releaseBootSplash({ immediate: appRuntimeConfig.test })
  if (!IS_TAURI) void registerServiceWorker()
}
