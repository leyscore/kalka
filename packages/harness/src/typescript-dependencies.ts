import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const DEPENDENCY_SOURCE = /^file:.*\/node_modules\/.*\.ts$/

/** Node announces type stripping on stderr as experimental, which reads as a fault in a host. */
function withoutWarnings<Result>(work: () => Result): Result {
  const emitWarning = process.emitWarning.bind(process)
  process.emitWarning = () => undefined
  try {
    return work()
  } finally {
    process.emitWarning = emitWarning
  }
}

/**
 * Lets Node load dependencies published as TypeScript, which it refuses under `node_modules`. Pi
 * needs it for `pi-mcp-adapter`, so sessions with MCP servers fail without it. Bun needs no help,
 * and a Node too old for it still starts the companion.
 */
export function loadTypeScriptDependencies(): void {
  if (process.versions.bun) return
  const { registerHooks, stripTypeScriptTypes } = process.getBuiltinModule('node:module')
  if (typeof registerHooks !== 'function' || typeof stripTypeScriptTypes !== 'function') return
  registerHooks({
    load(url, context, next) {
      if (!DEPENDENCY_SOURCE.test(url)) return next(url, context)
      const typed = readFileSync(fileURLToPath(url), 'utf8')
      const source = withoutWarnings(() => stripTypeScriptTypes(typed, { mode: 'transform' }))
      return { format: 'module', source, shortCircuit: true }
    }
  })
}
