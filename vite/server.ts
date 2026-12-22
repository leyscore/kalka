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
    // Vite forwards browser logs to the terminal when an agent starts it. Vue warnings carry the
    // component's props, and serializing the editor state behind them freezes the tab, so only
    // errors are forwarded.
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
