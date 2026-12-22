import path from 'node:path'

import type { Loader } from 'vitepress'
import { createChecker, type ComponentMetaChecker } from 'vue-component-meta'

import { readExports, type SdkFunction } from './exports.ts'

const REPOSITORY = path.resolve(process.cwd(), '../..')
const SDK = path.join(REPOSITORY, 'packages/vue')
const INDEX = path.join(SDK, 'src/index.ts')

/** What a component's sources say about it, by the name it is imported with. */
function describe(checker: ComponentMetaChecker, name: string, source: string) {
  const { props, events, slots, exposed } = checker.getComponentMeta(path.join(REPOSITORY, source))
  return {
    name,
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

/** Components that work together, by the folder their sources share. */
export interface SdkFamily {
  name: string
  components: SdkComponent[]
}

export interface SdkFunctionGroup {
  title: string
  functions: SdkFunction[]
}

export interface SdkReference {
  families: SdkFamily[]
  groups: SdkFunctionGroup[]
}

function read(): SdkReference {
  const checker = createChecker(path.join(SDK, 'tsconfig.json'), { schema: false })
  const program = checker.getProgram()
  if (!program) throw new Error('The sources of the SDK could not be read')
  const sections = readExports(program, INDEX, REPOSITORY)
  const families = new Map<string, SdkComponent[]>()
  for (const { name, source } of sections.flatMap(({ components }) => components)) {
    const family = path.basename(path.dirname(source))
    const members = families.get(family) ?? []
    families.set(family, [...members, describe(checker, name, source)])
  }
  return {
    families: Array.from(families, ([name, components]) => ({ name, components })),
    groups: sections.filter(({ functions }) => functions.length > 0)
  }
}

const shared = globalThis as { kalkaSdkReference?: SdkReference }

/**
 * Loads a part of the reference for a page. Type checking `packages/vue` takes some 700 MB and
 * VitePress bundles this module into the loader of each page, so the pages share one reading
 * through the global scope, until a source changes.
 */
export function reference<Part extends keyof SdkReference>(part: Part): Loader<SdkReference[Part]> {
  return {
    watch: [path.join(SDK, 'src/**/*.{ts,vue}')],
    load: (changed) => {
      if (changed.length > 0) shared.kalkaSdkReference = undefined
      shared.kalkaSdkReference ??= read()
      return shared.kalkaSdkReference[part]
    }
  }
}
