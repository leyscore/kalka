import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import type { Drawn } from '#dom-css-tests/behaviours/library'
import { exportStorybook } from '#dom-css/index'
import { createElement, type ComponentType } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createSSRApp, h, type Component, type Slots } from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'
import { renderToString } from 'vue/server-renderer'

export type Props = Record<string, unknown>

/** The stories of a component, by the name of each, as the module exports them. */
interface Stories {
  default: { component?: unknown; args: Props; argTypes?: Props; tags?: string[] }
  [story: string]: { args?: Props; tags?: string[]; play?: unknown }
}

/** What an export wrote for one component, running in an app. */
export interface Generated {
  /** The text of each file, by its path. */
  files: ReadonlyMap<string, string>
  folder: string
  /** What the module of the component has to render. */
  component: unknown
  stories: Stories
  html: (props?: Props) => Promise<string>
  /** The same, with bold text in a slot of the component. */
  htmlWith: (slot: string, bold: string) => Promise<string>
}

/** An app of one framework, where generated components find the packages that they import. */
export class App {
  private constructor(
    readonly framework: 'react' | 'vue',
    private readonly folder: string
  ) {}

  static async open(framework: 'react' | 'vue', packages: string[]): Promise<App> {
    const folder = await mkdtemp(join(tmpdir(), `kalka-${framework}-`))
    for (const name of packages) {
      const place = join(folder, 'node_modules', name)
      await mkdir(dirname(place), { recursive: true })
      await symlink(dirname(Bun.resolveSync(`${name}/package.json`, import.meta.dir)), place)
    }
    return new App(framework, folder)
  }

  close(): Promise<void> {
    return rm(this.folder, { recursive: true, force: true })
  }

  /** The file that a component with this name is written in. */
  file(name: string): string {
    return this.framework === 'react' ? `${name}.tsx` : `${name}.vue`
  }

  /** The line that imports a generated component into another. */
  importOf(name: string): string {
    return this.framework === 'react'
      ? `import { ${name} } from "./${name}"`
      : `import ${name} from './${name}.vue'`
  }

  /**
   * Props a control starts from. Radix has its own for these, so that it can change after, and
   * takes a list for a slider. Reka starts from what its model has.
   */
  startingAt({ checked, open, value }: { checked?: boolean; open?: boolean; value?: unknown }) {
    const isReact = this.framework === 'react'
    const props: Props = {}
    if (checked !== undefined) props[isReact ? 'defaultChecked' : 'checked'] = checked
    if (open !== undefined) props[isReact ? 'defaultOpen' : 'open'] = open
    if (value !== undefined) props[isReact ? 'defaultValue' : 'value'] = value
    return props
  }

  async generate({ graph, set }: Drawn): Promise<Generated> {
    const exported = await exportStorybook(graph, { framework: this.framework })
    const files = new Map(exported.map(({ path, content }) => [path, String(content)]))
    // Bun lists a folder once, at the first import from it, so no two exports share one.
    const folder = await mkdtemp(join(this.folder, `${set.name}-`))
    for (const [path, content] of files) {
      const isVue = path.endsWith('.vue')
      // Bun reads a compiled `Switch.vue.ts` where a story or a component imports `Switch.vue`.
      const [name, text] = isVue ? [`${path}.ts`, compileVue(path, content)] : [path, content]
      await writeFile(join(folder, name), text)
    }
    const module = await import(join(folder, this.file(set.name)))
    const stories: Stories = await import(join(folder, `${set.name}.stories.ts`))
    const isReact = this.framework === 'react'
    const component = isReact ? module[set.name] : module.default
    if (!component) throw new Error(`${this.file(set.name)} exports no component`)
    const render = isReact ? reactHTML : vueHTML
    return {
      files,
      folder,
      component,
      stories,
      html: (props = {}) => render(component, props),
      htmlWith: (slot, bold) => render(component, {}, [slot, bold])
    }
  }
}

function compileVue(path: string, source: string): string {
  const { descriptor, errors } = parse(source, { filename: path })
  if (errors.length > 0) throw new AggregateError(errors, `${path} does not parse`)
  return compileScript(descriptor, { id: path, inlineTemplate: true }).content
}

async function reactHTML(component: ComponentType<Props>, props: Props, slot?: [string, string]) {
  const filled = slot ? { ...props, [slot[0]]: createElement('b', null, slot[1]) } : props
  return renderToStaticMarkup(createElement(component, filled))
}

function vueHTML(component: Component, props: Props, slot?: [string, string]): Promise<string> {
  const slots: Record<string, Slots[string]> = slot ? { [slot[0]]: () => [h('b', slot[1])] } : {}
  return renderToString(createSSRApp({ render: () => h(component, props, slots) }))
}

export const openReact = () =>
  App.open('react', [
    'react',
    'react-dom',
    'radix-ui',
    '@iconify/react',
    'storybook',
    '@types/react'
  ])

export const openVue = () => App.open('vue', ['vue', 'reka-ui', '@iconify/vue', 'storybook'])

/** What each element of a role, or with an attribute, says for that attribute, in order. */
export function attributes(html: string, tag: RegExp, name: string): (string | undefined)[] {
  const value = new RegExp(`\\s${name}="([^"]*)"`)
  return (html.match(/<[a-z][^>]*>/g) ?? [])
    .filter((element) => tag.test(element))
    .map((element) => value.exec(element)?.[1])
}
