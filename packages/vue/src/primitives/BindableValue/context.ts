import { createContext } from '#vue/internal/create-context'
import type { BindableValueContext } from '#vue/primitives/BindableValue/types'

const [useAnyBinding, provideAnyBinding, useAnyOptionalBinding] =
  createContext<BindableValueContext>('BindableValue')

// Injection cannot carry the value's type, so it is erased here; each reader names the type its
// field edits, a number or a color.
export function provideBindableValue<V>(binding: BindableValueContext<V>) {
  provideAnyBinding(binding as BindableValueContext)
}

export function useBindableValue<V>(): BindableValueContext<V> {
  return useAnyBinding() as BindableValueContext<V>
}

/** For parts that also work outside a binding, such as number fields and swatches. */
export function useOptionalBindableValue<V>(): BindableValueContext<V> | undefined {
  return useAnyOptionalBinding() as BindableValueContext<V> | undefined
}
