// Stands in for `shiki` in the app build (vite/aliases.ts). The full `shiki` entry lists every
// grammar and theme it ships, so the build emitted about 250 chunks (near 10 MB) for languages the
// chat never highlights. This module offers the same exports `@stream-markdown/code` reads, over
// only the languages in `config.ts` and the two GitHub themes.
import type { BundledLanguageInfo, BundledThemeInfo } from 'shiki/core'
import { createBundledHighlighter } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'

export * from 'shiki/core'
export { createJavaScriptRegexEngine } from 'shiki/engine/javascript'

export const bundledLanguagesInfo: BundledLanguageInfo[] = [
  {
    id: 'shellscript',
    name: 'Shell',
    aliases: ['bash', 'sh', 'shell', 'zsh'],
    import: () => import('shiki/langs/shellscript.mjs')
  },
  { id: 'css', name: 'CSS', import: () => import('shiki/langs/css.mjs') },
  { id: 'html', name: 'HTML', import: () => import('shiki/langs/html.mjs') },
  {
    id: 'javascript',
    name: 'JavaScript',
    aliases: ['js', 'cjs', 'mjs'],
    import: () => import('shiki/langs/javascript.mjs')
  },
  { id: 'json', name: 'JSON', import: () => import('shiki/langs/json.mjs') },
  {
    id: 'markdown',
    name: 'Markdown',
    aliases: ['md'],
    import: () => import('shiki/langs/markdown.mjs')
  },
  { id: 'tsx', name: 'TSX', import: () => import('shiki/langs/tsx.mjs') },
  {
    id: 'typescript',
    name: 'TypeScript',
    aliases: ['ts', 'cts', 'mts'],
    import: () => import('shiki/langs/typescript.mjs')
  },
  { id: 'vue', name: 'Vue', import: () => import('shiki/langs/vue.mjs') },
  {
    id: 'yaml',
    name: 'YAML',
    aliases: ['yml'],
    import: () => import('shiki/langs/yaml.mjs')
  }
]

export const bundledThemesInfo: BundledThemeInfo[] = [
  {
    id: 'github-light',
    displayName: 'GitHub Light',
    type: 'light',
    import: () => import('shiki/themes/github-light.mjs')
  },
  {
    id: 'github-dark',
    displayName: 'GitHub Dark',
    type: 'dark',
    import: () => import('shiki/themes/github-dark.mjs')
  }
]

export const bundledLanguages = Object.fromEntries(
  bundledLanguagesInfo.flatMap((info) =>
    [info.id, ...(info.aliases ?? [])].map((name) => [name, info.import])
  )
)

export const bundledThemes = Object.fromEntries(
  bundledThemesInfo.map((info) => [info.id, info.import])
)

export const createHighlighter = createBundledHighlighter({
  langs: bundledLanguages,
  themes: bundledThemes,
  engine: () => createJavaScriptRegexEngine()
})
