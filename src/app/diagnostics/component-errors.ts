import type { App } from 'vue'

import { recordRuntimeError } from './events/runtime'

/**
 * Keeps the errors that components throw, which Vue hands to the app it runs and to nobody else:
 * the window never hears of them. They go to the diagnostics and still show in the console.
 */
export function followComponentErrors(app: App): App {
  app.config.errorHandler = (thrown, _component, during) => {
    recordRuntimeError(thrown, 'vue', during)
    console.error(thrown)
  }
  return app
}
