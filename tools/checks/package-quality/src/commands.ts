import { defineCommand } from 'citty'

import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'

import { checkManifests } from './manifests.ts'
import { checkEntrypoints, checkTypeResolution } from './published.ts'
import { smokeTest } from './smoke.ts'
import { timed } from './timing.ts'

async function check(root: string): Promise<void> {
  await timed('metadata', () => checkManifests(root))
  await timed('Publint', () => checkEntrypoints(root))
  await timed('ATTW', () => checkTypeResolution(root))
  console.log('Package metadata, Publint and ATTW checks passed.')
}

function onWorkspace(
  name: string,
  description: string,
  steps: ReadonlyArray<(root: string) => Promise<void>>
) {
  return defineCommand({
    meta: { name, description },
    args: { root: { type: 'string', description: 'Explicit workspace root' } },
    run: async ({ args }) => {
      const root = await resolveWorkspaceRoot(process.cwd(), args.root)
      for (const step of steps) await step(root)
    }
  })
}

export const packageQuality = defineCommand({
  meta: { name: 'package-quality', description: 'Validate the public packages of Kalka' },
  subCommands: {
    check: onWorkspace('check', 'Check manifests and declarations', [check]),
    smoke: onWorkspace('smoke', 'Install and use the built packages', [smokeTest]),
    verify: onWorkspace('verify', 'Run the checks, then the smoke test', [check, smokeTest])
  }
})
