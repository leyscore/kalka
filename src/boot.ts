import { createHead } from '@unhead/vue/client'
import { createApp, nextTick } from 'vue'

import { createHeldScopePlugin, createRetainedScopePlugin } from '@kalka/vue'

import './app.css'
import { installDesignJSXSandbox } from '@/app/code/sandbox/install'
import { recordRuntimeError } from '@/app/diagnostics'
import { preloadFonts } from '@/app/editor/fonts'
import { installOffscreenLayout } from '@/app/editor/layout/offscreen'
import { appRuntimeConfig } from '@/app/runtime/config'
import { observeBootErrors } from '@/app/shell/support/boot'
import { reportBootFailure } from '@/app/shell/support/gate'
import { releaseBootSplash } from '@/app/shell/support/splash'
import { IS_TAURI } from '@/constants'

import App from './App.vue'
import router from './router'

/**
 * Application entry, loaded by `main.ts` only after the support gate passes.
 * Keeping it behind a dynamic import means an unsupported engine never
 * evaluates the app bundle and can still show the gate's guidance.
 */
export async function boot(): Promise<void> {
  preloadFonts()
  installOffscreenLayout()
  installDesignJSXSandbox()
  const head = createHead()
  const app = createApp(App)
  const bootErrors = observeBootErrors(app)
  app
    .use(router)
    .use(head)
    .use(createRetainedScopePlugin())
    .use(createHeldScopePlugin())
    .mount('#app')

  await router.isReady()
  await nextTick()
  performance.mark('kalka:mounted')
  const failure = bootErrors.stop()
  if (failure) {
    await reportBootFailure(failure.error)
    return
  }
  void releaseBootSplash({ immediate: appRuntimeConfig.test })
  // Component errors after boot reach only this handler, not the window; keep them diagnosable.
  app.config.errorHandler = (error, _instance, info) => {
    recordRuntimeError(error, 'vue', info)
    console.error(error)
  }

  if (!IS_TAURI) {
    void import('virtual:pwa-register').then(({ registerSW }) => {
      registerSW({ immediate: true })
      return undefined
    })
  }
}
