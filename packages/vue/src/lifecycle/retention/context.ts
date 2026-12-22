import { hasInjectionContext, inject, provide } from 'vue'
import type { InjectionKey, Ref } from 'vue'

type Activity = Readonly<Ref<boolean>>

/**
 * Whether the panel a component is in is shown: null in an app where panels can rest, outside of
 * one that does. An app without the plugin that makes them rest provides nothing.
 */
export const RETAINED_ACTIVITY: InjectionKey<Activity | null> = Symbol('retained-activity')

/** Lets the components kept alive below rest while `active` is off. */
export function provideRetainedActivity(active: Activity): void {
  if (inject(RETAINED_ACTIVITY, undefined) === undefined)
    throw new Error('Retained activity requires createRetainedScopePlugin')
  provide(RETAINED_ACTIVITY, active)
}

export function useRetainedActivity(): Activity | undefined {
  return (hasInjectionContext() && inject(RETAINED_ACTIVITY, null)) || undefined
}
