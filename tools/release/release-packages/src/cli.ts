#!/usr/bin/env bun
import { defineCommand, runMain } from 'citty'

import { buildPublicPackages, resolveWorkspaceRoot } from '@kalka/package-artifacts-tools'

import { preparePackages } from './prepare.ts'
import { packPackages, publishPackages } from './publish.ts'

function step(name: string, description: string, work: (root: string) => Promise<unknown>) {
  return defineCommand({
    meta: { name, description },
    args: { root: { type: 'string', description: 'Explicit workspace root' } },
    run: async ({ args }) => void (await work(await resolveWorkspaceRoot(process.cwd(), args.root)))
  })
}

await runMain(
  defineCommand({
    meta: { name: 'release-packages', description: 'Build and publish verified npm packages' },
    subCommands: {
      build: step('build', 'Build the public packages, dependencies first', (root) =>
        buildPublicPackages(root)
      ),
      prepare: step('prepare', 'Lay out what each package ships in .publish/', (root) =>
        preparePackages(root)
      ),
      pack: step('pack', 'Pack .publish/ into checked archives', (root) => packPackages(root)),
      publish: step('publish', 'Verify the archives and publish the new versions', (root) =>
        publishPackages(root)
      )
    }
  })
)
