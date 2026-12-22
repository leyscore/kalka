import type { Plugin } from 'vite'

/** Imports prompts, documents and Kiwi schemas as text. */
export function rawMarkdownPlugin(): Plugin {
  return {
    name: 'raw-text-assets',
    transform: {
      filter: { id: /\.(?:md|kiwi)$/ },
      handler: (text) => ({ code: `export default ${JSON.stringify(text)}`, map: null })
    }
  }
}
