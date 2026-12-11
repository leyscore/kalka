import { hasInjectionContext, inject, provide } from 'vue'
import type { App, ComponentInternalInstance, EffectScope, InjectionKey } from 'vue'

/** A component of a held subtree: its scope, and the instance that says whether it is kept away. */
export interface HeldComponent {
  scope: EffectScope
  instance: ComponentInternalInstance
}

export interface UpdateHold {
  /** Puts off every update of the components below until `release`. A second call adds nothing. */
  hold: () => void
  /** Lets the components below run the updates they put off. */
  release: () => void
  /** Whether updates are being put off. */
  isHeld: () => boolean
}

const HELD_COMPONENTS: InjectionKey<Set<HeldComponent>> = Symbol('held-components')
const HELD_SCOPES_INSTALLED: InjectionKey<boolean> = Symbol('held-scopes-installed')

export function installHeldScopes(app: App): void {
  app.provide(HELD_SCOPES_INSTALLED, true)
}

/**
 * Lets the calling component put off the updates of everything below it, its own excluded, so
 * that a costly subtree waits for something more urgent to reach the screen. Held components
 * neither render nor run watchers; each catches up once on release.
 */
export function provideUpdateHold(): UpdateHold {
  if (!inject(HELD_SCOPES_INSTALLED, false)) {
    throw new Error('An update hold requires createHeldScopePlugin')
  }
  const components = new Set<HeldComponent>()
  provide(HELD_COMPONENTS, components)
  let held: HeldComponent[] | null = null
  return {
    hold() {
      if (held) return
      held = []
      for (const component of components) {
        // A retained panel kept away is paused by its own plugin, and resumed by it alone.
        if (component.instance.isDeactivated || !component.scope.active) continue
        component.scope.pause()
        held.push(component)
      }
    },
    release() {
      const released = held
      held = null
      if (!released) return
      for (const { scope, instance } of released) {
        if (scope.active && !instance.isDeactivated) scope.resume()
      }
    },
    isHeld: () => held !== null
  }
}

export function useHeldComponents(): Set<HeldComponent> | undefined {
  return hasInjectionContext() ? inject(HELD_COMPONENTS, undefined) : undefined
}
