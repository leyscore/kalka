import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

import { reactProject, type SiteProject } from '#dom-css/export'
import { createElement, type ComponentType, type ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

/** As much of the router as a page needs to be drawn once. */
const ROUTER = `
export const createFileRoute = () => (options) => { globalThis.pageData = options.staticData; return options }
export const createRootRoute = (options) => options
export const useMatches = ({ select }) => select([{ staticData: globalThis.pageData ?? {} }])
export const HeadContent = () => null
export const Scripts = () => null
`

interface Routes {
  Route: {
    component: ComponentType
    shellComponent: ComponentType<{ children: ReactNode }>
  }
}

/** The HTML that React draws for the page of each slug, from the files of the project. */
export async function drawnByReact(
  site: SiteProject,
  slugs: readonly string[]
): Promise<Record<string, string>> {
  const folder = await mkdtemp(join(tmpdir(), 'kalka-react-site-'))
  const write = async (path: string, content: string) => {
    await mkdir(dirname(join(folder, path)), { recursive: true })
    await writeFile(join(folder, path), content)
  }
  try {
    await write('node_modules/@tanstack/react-router/index.js', ROUTER)
    for (const name of ['react', 'react-dom']) {
      const from = dirname(Bun.resolveSync(`${name}/package.json`, import.meta.dir))
      await symlink(from, join(folder, 'node_modules', name))
    }
    for (const { path, content } of reactProject(site))
      if (/\.tsx?$/.test(path) && !path.endsWith('.d.ts'))
        await write(
          path,
          String(content).replaceAll(/import (\w+) from ".*\?url"/g, 'const $1 = ""')
        )
    const pages: Record<string, string> = {}
    const root: Routes = await import(join(folder, 'src/routes/__root.tsx'))
    for (const slug of slugs) {
      const page: Routes = await import(join(folder, `src/routes/${slug}.tsx`))
      const body = createElement(page.Route.component)
      pages[slug] = renderToStaticMarkup(createElement(root.Route.shellComponent, null, body))
    }
    return pages
  } finally {
    await rm(folder, { recursive: true, force: true })
  }
}

/** The text of a file of the project. */
export function fileOf(site: SiteProject, path: string): string {
  const file = reactProject(site).find((candidate) => candidate.path === path)
  if (!file) throw new Error(`No file ${path}`)
  return String(file.content)
}
