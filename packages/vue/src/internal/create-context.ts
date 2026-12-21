import { inject, provide } from 'vue'
import type { InjectionKey } from 'vue'

/**
 * The link between a primitive's root and its parts: a reader that throws when the root is
 * missing, the root's provider, and a reader for parts that also work on their own.
 */
export function createContext<Context extends object>(name: string) {
  const key: InjectionKey<Context> = Symbol(name)

  const useOptional = (): Context | undefined => inject(key, undefined)

  const use = (): Context => {
    const context = useOptional()
    if (context) return context
    throw new Error(`[kalka] ${name} parts must be rendered inside ${name}Root`)
  }

  const provideContext = (context: Context): void => provide(key, context)

  return [use, provideContext, useOptional] as const
}
