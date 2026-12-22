import { effectScope } from 'vue'

/**
 * Has each store a factory builds live in an effect scope of its own, which `dispose` stops. What
 * a store sets up joins that scope and cleans up with it. Built inside a component's setup, it
 * would join the component's instead, which keeps the store, with its whole document, alive after
 * its tab closes.
 */
export function inScopeOfItsOwn<Args extends unknown[], Store extends object>(
  build: (...args: Args) => Store
) {
  return (...args: Args): Store & { dispose(): void } => {
    const scope = effectScope(true)
    const dispose = () => scope.stop()
    let store: Store | undefined
    try {
      store = scope.run(() => build(...args))
    } finally {
      if (!store) dispose()
    }
    if (!store) throw new Error('The store was built in a scope that has ended')
    return Object.assign(store, { dispose })
  }
}
