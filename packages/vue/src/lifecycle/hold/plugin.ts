import { getCurrentInstance, getCurrentScope, onScopeDispose } from 'vue'
import type { Plugin } from 'vue'

import { installHeldScopes, useHeldComponents } from './context'

/**
 * Registers every component below a `provideUpdateHold()` with it. Vue component scopes are
 * detached, so a hold pauses each one. Requires Vue's Options API (enabled by default) for the
 * beforeCreate mixin hook.
 */
export function createHeldScopePlugin(): Plugin {
  return {
    install(app) {
      installHeldScopes(app)
      app.mixin({
        beforeCreate() {
          const components = useHeldComponents()
          const scope = getCurrentScope()
          const instance = getCurrentInstance()
          if (!components || !scope || !instance) return
          const component = { scope, instance }
          components.add(component)
          onScopeDispose(() => components.delete(component))
        }
      })
    }
  }
}
