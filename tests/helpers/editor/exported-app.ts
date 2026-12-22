import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { test as base, expect, type Locator, type Page } from '@playwright/test'
import react from '@vitejs/plugin-react'
import vue from '@vitejs/plugin-vue'
import { createServer, type ViteDevServer } from 'vite'

import { exportStorybook } from '@kalka/dom-css'
import type { SceneGraph } from '@kalka/scene-graph'

export const FRAMEWORKS = ['vue', 'react'] as const
type Framework = (typeof FRAMEWORKS)[number]

interface GeneratedFiles {
  component: string
  stories: string
}

/**
 * Plays the default story as Storybook does: it hands the play function its own `within` and
 * `userEvent`, once the framework has put the story in the page. `data-played` says how it went.
 */
const STORYBOOK = `
import { userEvent, within } from 'storybook/test'

export function playIn(place, { play }) {
  const start = new MutationObserver(run)
  start.observe(place, { childList: true })
  if (place.firstElementChild) run()
  function run() {
    start.disconnect()
    Promise.resolve(play?.({ canvasElement: place, canvas: within(place), userEvent })).then(
      () => (place.dataset.played = 'to the end'),
      (failure) => (place.dataset.played = String(failure))
    )
  }
}
`

/** The app someone would paste the export in: the control as is, disabled, and as its story. */
const APPS = {
  vue: ({ component, stories }: GeneratedFiles) => `
import { createApp, h } from 'vue'
import Control from './${component}'
import meta, { Default } from './${stories}'
import { playIn } from './storybook'

const show = (id, props) => createApp(() => h(Control, props)).mount('#' + id)
show('control', { class: 'custom' })
show('disabled', { disabled: true })
playIn(document.getElementById('story'), Default)
show('story', { ...meta.args, ...Default.args })
`,
  react: ({ component, stories }: GeneratedFiles) => `
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import * as exported from './${component}'
import meta, { Default } from './${stories}'
import { playIn } from './storybook'

const [Control] = Object.values(exported)
const show = (id, props) =>
  createRoot(document.getElementById(id)).render(createElement(Control, props))
show('control', { className: 'custom' })
show('disabled', { disabled: true })
playIn(document.getElementById('story'), Default)
show('story', { ...meta.args, ...Default.args })
`
}

const PAGE = `<!doctype html>
<div id="control"></div><div id="disabled"></div><div id="story"></div>
<script type="module" src="/app.js"></script>`

const withoutEnding = (path: string) => path.replace(/\.tsx?$/, '')

/** The components of a document exported as code, at work in a small app of that framework. */
export class ExportedApp {
  readonly control: Locator
  readonly disabled: Locator
  readonly story: Locator
  private server?: ViteDevServer

  constructor(
    private readonly page: Page,
    private readonly framework: Framework,
    private readonly folder: string
  ) {
    this.control = page.locator('#control')
    this.disabled = page.locator('#disabled')
    this.story = page.locator('#story')
  }

  /** The outermost element of the control. */
  get root(): Locator {
    return this.control.locator('> *').first()
  }

  /** The elements a drawn part became. */
  part(component: string, name: string): Locator {
    return this.control.locator(`[class*="${component}__${name}"]`)
  }

  /**
   * Exports a document and opens an app that shows its component `name`. The app sits in the
   * repository, so it finds Vue, React and their headless controls where an app would have them.
   */
  async open(document: SceneGraph, name: string): Promise<void> {
    const { framework, folder } = this
    const files = await exportStorybook(document, { framework })
    const [component, stories] = [/\.(vue|tsx)$/, /\.stories\.ts$/].map((kind) => {
      const file = files.find(({ path }) => path.startsWith(`${name}.`) && kind.test(path))
      if (!file) throw new Error(`${name} was not exported`)
      return withoutEnding(file.path)
    })
    const contents = [
      ...files,
      { path: 'storybook.js', content: STORYBOOK },
      { path: 'app.js', content: APPS[framework]({ component, stories }) },
      { path: 'index.html', content: PAGE }
    ]
    for (const { path, content } of contents) {
      await mkdir(dirname(join(folder, path)), { recursive: true })
      await writeFile(join(folder, path), content)
    }
    this.server = await createServer({
      root: folder,
      configFile: false,
      logLevel: 'silent',
      // The editor under test prepares its modules in the shared cache, and would lose them.
      cacheDir: join(folder, '.vite'),
      plugins: [framework === 'vue' ? vue() : react()],
      server: { host: '127.0.0.1', port: 0 }
    })
    await this.server.listen()
    await this.page.goto(this.server.resolvedUrls?.local[0] ?? '')
  }

  close(): Promise<void> | undefined {
    return this.server?.close()
  }
}

/** A test of an exported component. `framework` picks what it is exported to. */
export const test = base.extend<{ framework: Framework; app: ExportedApp }>({
  framework: ['vue', { option: true }],
  app: async ({ page, framework }, use, info) => {
    const app = new ExportedApp(page, framework, info.outputPath('app'))
    await use(app)
    await app.close()
  }
})

export { expect }
