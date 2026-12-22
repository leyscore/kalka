import path from 'node:path'

import { transformerTwoslash } from '@shikijs/vitepress-twoslash'
import { createFileSystemTypesCache } from '@shikijs/vitepress-twoslash/cache-fs'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, type MarkdownRenderer } from 'vitepress'
import llmstxt from 'vitepress-plugin-llms'

import { ensureBrandAssets } from '@kalka/brand-tools'

import { SIDEBARS } from './navigation.ts'
import { ADDRESS, HEAD, TITLE, describePage } from './site.ts'

const HERE = import.meta.dirname
const PACKAGES = path.join(HERE, '../..')

/** CI only checks that the site builds, so it leaves out the text versions made for agents. */
const withTextVersions = process.env.KALKA_DOCS_FAST_BUILD !== '1'

await ensureBrandAssets(['docs'])

/** Type checks the code of `twoslash` blocks against the sources, and keeps what it found. */
const checkExamples = transformerTwoslash({
  typesCache: createFileSystemTypesCache({ dir: path.join(HERE, 'cache/twoslash') }),
  twoslashOptions: {
    compilerOptions: {
      baseUrl: path.dirname(PACKAGES),
      paths: { '@kalka/vue': ['packages/vue/src/index.ts'], '#vue/*': ['packages/vue/src/*'] }
    }
  }
})

/** Shows `style={{ … }}` in a sentence as it is written, where Vue would run it. */
function keepInlineCode({ renderer: { rules } }: MarkdownRenderer): void {
  const render = rules.code_inline
  rules.code_inline = (tokens, index, ...rest) => {
    tokens[index].attrSet('v-pre', '')
    return render?.(tokens, index, ...rest) ?? ''
  }
}

export default defineConfig({
  title: TITLE,
  description:
    'Developer documentation for Kalka, a design editor whose canvas is real HTML and CSS.',
  head: HEAD,
  transformPageData: describePage,
  sitemap: { hostname: ADDRESS },
  appearance: 'dark',
  cleanUrls: true,
  lastUpdated: true,

  markdown: { config: keepInlineCode, codeTransformers: [checkExamples] },

  vite: {
    resolve: {
      alias: {
        '#docs': HERE,
        '#vue': path.join(PACKAGES, 'vue/src')
      }
    },
    plugins: [
      tailwindcss(),
      llmstxt({
        domain: ADDRESS,
        generateLLMsTxt: withTextVersions,
        generateLLMsFullTxt: withTextVersions,
        generateLLMFriendlyDocsForEachPage: withTextVersions,
        injectLLMHint: false,
        customTemplateVariables: {
          title: TITLE,
          description:
            'Developer documentation for Kalka, a design editor whose canvas is real HTML and CSS: architecture, scene graph, CLI, MCP server, Vue SDK and file formats.',
          details: `Use this file as the compact map for agents. For complete Markdown content, fetch ${ADDRESS}/llms-full.txt.`
        }
      })
    ]
  },

  themeConfig: {
    logo: { light: '/brand/mark.svg', dark: '/brand/mark-dark.svg', alt: 'Kalka' },
    nav: [
      { text: 'Automation', link: '/programmable/' },
      { text: 'SDK', link: '/programmable/sdk/' },
      { text: 'Reference', link: '/reference/cli' },
      { text: 'Development', link: '/development/contributing' },
      { text: 'kalka.design', link: 'https://kalka.design' }
    ],
    sidebar: SIDEBARS,
    search: { provider: 'local' },
    socialLinks: [{ icon: 'github', link: 'https://github.com/leyscore/kalka' }],
    editLink: { pattern: 'https://github.com/leyscore/kalka/edit/main/packages/docs/:path' },
    footer: { message: 'Released under the MIT License.' }
  }
})
