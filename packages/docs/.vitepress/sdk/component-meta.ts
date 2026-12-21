import path from 'node:path'

import type { Loader } from 'vitepress'
import { createChecker, type ComponentMetaChecker } from 'vue-component-meta'

const REPOSITORY = path.resolve(process.cwd(), '../..')

/** What a component's sources say about it. */
function describe(checker: ComponentMetaChecker, source: string) {
  const { name, props, events, slots, exposed } = checker.getComponentMeta(
    path.join(REPOSITORY, source)
  )
  return {
    name: name ?? path.basename(source, '.vue'),
    source,
    props: props
      .filter((prop) => !prop.global)
      .map(({ name, type, description, required, default: fallback }) => ({
        name,
        type,
        description,
        required,
        default: fallback
      })),
    events: events.map(({ name, type, description }) => ({ name, payload: type, description })),
    slots: slots.map(({ name, type, description }) => ({ name, props: type, description })),
    exposed: exposed.map(({ name, type, description }) => ({ name, type, description }))
  }
}

export type SdkComponent = ReturnType<typeof describe>

const shared = globalThis as { kalkaDocsChecker?: ComponentMetaChecker }

/**
 * The type checker of `packages/vue`. It takes some 700 MB, and VitePress bundles this module
 * into every page's loader, so the loaders share one through the global scope.
 */
function sharedChecker(): ComponentMetaChecker {
  shared.kalkaDocsChecker ??= createChecker(path.join(REPOSITORY, 'packages/vue/tsconfig.json'), {
    schema: false
  })
  return shared.kalkaDocsChecker
}

/**
 * Loads the props, events, slots and exposed members of a primitive's parts for its page:
 * `('NumberField', ['Root'])` reads `NumberField/NumberFieldRoot.vue`.
 */
export function primitive(name: string, parts: string[]): Loader<{ components: SdkComponent[] }> {
  const sources = parts.map((part) => `packages/vue/src/primitives/${name}/${name}${part}.vue`)
  return {
    watch: sources.map((source) => path.join(REPOSITORY, source)),
    load: () => {
      const checker = sharedChecker()
      return { components: sources.map((source) => describe(checker, source)) }
    }
  }
}
