import {
  getCurrentScope,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  type EffectScope,
  type Plugin,
  type Ref
} from 'vue'

import { RETAINED_ACTIVITY, useRetainedActivity } from './context'

/** Runs `work` once the next render is done, unless the function it returns is called first. */
function afterRender(work: () => void): () => void {
  let isWanted = true
  void nextTick(() => {
    if (isWanted) work()
  })
  return () => {
    isWanted = false
  }
}

/** Stops a component's effects while its panel is put away, and wakes them when it is back. */
function rest(scope: EffectScope, isShown: Readonly<Ref<boolean>>) {
  let keepAwake: (() => void) | undefined
  onDeactivated(() => {
    // What closes with the panel, such as a popup, renders its end before everything stops.
    keepAwake = afterRender(() => {
      if (scope.active && !isShown.value) scope.pause()
    })
  })
  onActivated(() => {
    keepAwake?.()
    scope.resume()
  })
  onBeforeUnmount(() => keepAwake?.())
}

/**
 * Lets the components inside a KeepAlive tree that asks for it rest while they are put away. Each
 * one rests on its own, as a component's scope is not part of its parent's: pausing the root would
 * leave the others running. It needs Vue's Options API, which is on by default, for the mixin.
 */
export function createRetainedScopePlugin(): Plugin {
  return {
    install(app) {
      app.provide(RETAINED_ACTIVITY, null)
      app.mixin({
        beforeCreate() {
          const isShown = useRetainedActivity()
          const scope = getCurrentScope()
          if (isShown && scope) rest(scope, isShown)
        }
      })
    }
  }
}
