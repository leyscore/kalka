import type { Plugin, UserConfig } from 'vite'

/** The module `src/main.ts` imports once the support gate passed: the app itself. */
const BOOT = /[\\/]src[\\/]boot\.ts$/
/** The support gate, which must run on engines that cannot run the app: none of it moves. */
const GATE = /[\\/]src[\\/]main\.ts$/
/** The small windows that are pages of their own: Software Update and the agent progress. */
const WINDOWS = [/[\\/]src[\\/]updater\.ts$/, /[\\/]src[\\/]agent-progress\.ts$/]

/** What the plugin reads of a module: its static imports. */
interface ModuleGraph {
  getModuleIds(): IterableIterator<string>
  getModuleInfo(id: string): { importedIds: readonly string[] } | null
}

/** Every module `roots` import statically, directly or through others, roots included. */
function staticClosure(graph: ModuleGraph, roots: string[]): Set<string> {
  const seen = new Set<string>()
  const pending = [...roots]
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    if (seen.has(id)) continue
    seen.add(id)
    for (const imported of graph.getModuleInfo(id)?.importedIds ?? []) pending.push(imported)
  }
  return seen
}

/**
 * Puts the code the first screen runs into two chunks instead of a few hundred. Rolldown splits
 * the app by shared imports, so the first screen loaded about 250 files: each a request to the
 * `kalka-app://` protocol, a `modulepreload` link the preload helper adds one by one before the
 * app starts loading, and a module record to link. Two files do the same work at once, and V8's
 * code cache keeps them compiled.
 *
 * `startup` holds what `src/boot.ts` imports statically and no other page does. `startup-shared`
 * holds what it shares with the small windows (Vue, the UI kit, i18n), which those windows load
 * whole instead of in pieces. The support gate's own modules stay where they are, so the gate
 * still runs before any app code loads; code the app imports dynamically stays split as before.
 */
export function startupChunkPlugin(): Plugin {
  const startup = new Set<string>()
  const shared = new Set<string>()
  return {
    name: 'kalka-startup-chunk',
    apply: 'build',
    config(): UserConfig {
      return {
        build: {
          rolldownOptions: {
            output: {
              codeSplitting: {
                // Pulling dependencies in too would move the gate's own modules into a group.
                includeDependenciesRecursively: false,
                groups: [
                  { name: 'startup', test: (id: string) => startup.has(id) },
                  { name: 'startup-shared', test: (id: string) => shared.has(id) }
                ]
              }
            }
          }
        }
      }
    },
    buildEnd() {
      const ids = [...this.getModuleIds()]
      const closureOf = (patterns: RegExp[]) =>
        staticClosure(
          this,
          ids.filter((id) => patterns.some((pattern) => pattern.test(id)))
        )
      const gate = closureOf([GATE])
      const windows = closureOf(WINDOWS)
      startup.clear()
      shared.clear()
      for (const id of closureOf([BOOT])) {
        if (gate.has(id)) continue
        ;(windows.has(id) ? shared : startup).add(id)
      }
    }
  }
}
