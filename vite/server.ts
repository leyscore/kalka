import { resolve } from 'node:path'

import { normalizePath, type ServerOptions } from 'vite'

/** Where the app imports Markdown from; any other is documentation. */
const MARKDOWN_SOURCES = /\/(?:src|packages\/(?:core|vue)\/src)\//

/** Parts of the repository that no page of the app is made from. */
const NOT_THE_APP = [
  'electron',
  'packages/cli',
  'packages/mcp',
  'packages/docs',
  'tests',
  '.github',
  '.pi'
]

/**
 * Checkouts inside this one, such as agents' worktrees, whose edits must not reload this app.
 * They are named by their full path because this checkout can itself be one of them.
 */
const NESTED_CHECKOUTS = ['.worktrees', '.claude']

function isDocumentation(path: string): boolean {
  const file = normalizePath(path)
  return file.endsWith('.md') && !MARKDOWN_SOURCES.test(file)
}

/** The development server; `host` serves it, and its reloads, to other devices as well. */
export function createDevServerOptions(host: string | undefined, rootDir: string): ServerOptions {
  const port = 1420
  return {
    port,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: 'ws', host, port: port + 1 } : undefined,
    // Started by an agent, Vite prints the browser's console too. Not Vue's warnings: they come
    // with props, so with a whole document, and the tab hangs while it is turned into text.
    forwardConsole: { unhandledErrors: true, logLevels: ['error'] },
    watch: {
      ignored: [
        ...NOT_THE_APP.map((folder) => `**/${folder}/**`),
        ...NESTED_CHECKOUTS.map((folder) => `${normalizePath(resolve(rootDir, folder))}/**`),
        isDocumentation
      ]
    }
  }
}
