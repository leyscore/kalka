import { code } from '@stream-markdown/code'

/** Code blocks are colored in these languages, which `shiki.ts` bundles; others stay plain. */
const HIGHLIGHTED = code({
  theme: ['github-light', 'github-dark'],
  langs: [
    'bash',
    'css',
    'html',
    'javascript',
    'json',
    'markdown',
    'tsx',
    'typescript',
    'vue',
    'yaml'
  ]
})

export const markdownExtensions = { code: HIGHLIGHTED }

/** What a reply may link to, and load: any web or mail link, but images only from the app itself. */
export function createMarkdownHardenOptions(origin: string) {
  return {
    allowedProtocols: ['http', 'https', 'mailto'],
    allowedLinkPrefixes: ['*'],
    allowedImagePrefixes: [new URL('/', origin).href],
    allowDataImages: false
  }
}
