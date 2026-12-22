import path from 'node:path'

import { CommandError, run, type Output } from './command.ts'
import { settleAll } from './failures.ts'
import { dependencyLevels } from './workspace/order.ts'
import { publicPackages, type WorkspacePackage } from './workspace/packages.ts'
import { resolveWorkspaceRoot } from './workspace/root.ts'

const BUILD_TIMEOUT_MS = 180_000

export interface BuildOptions {
  /** Hides the progress and what the builds print. */
  quiet?: boolean
}

/**
 * Builds the public packages and returns them in the order of their dependencies. Packages that
 * do not depend on each other build at the same time; what one prints is shown whole once it is
 * done, so that their outputs do not mix.
 */
export async function buildPublicPackages(
  root: string,
  { quiet = false }: BuildOptions = {}
): Promise<WorkspacePackage[]> {
  const show = ({ stderr, stdout }: Output) => {
    if (quiet) return
    process.stdout.write(stdout)
    process.stderr.write(stderr)
  }
  const build = async ({ directory, manifest }: WorkspacePackage) => {
    if (!manifest.scripts?.build) return
    if (!quiet) console.log(`Building ${manifest.name}`)
    try {
      show(
        await run(['bun', 'run', 'build'], {
          cwd: path.join(root, directory),
          timeoutMs: BUILD_TIMEOUT_MS
        })
      )
    } catch (error) {
      if (!(error instanceof CommandError)) throw error
      show(error.output)
      throw new Error(`Building ${manifest.name} failed: ${error.message}`, { cause: error })
    }
  }

  const levels = dependencyLevels(await publicPackages(root))
  for (const level of levels) await settleAll(level, build)
  return levels.flat()
}

if (import.meta.main) await buildPublicPackages(await resolveWorkspaceRoot(process.cwd()))
