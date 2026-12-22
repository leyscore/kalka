import { fileURLToPath } from 'node:url'

import sharp from 'sharp'

import { type Build, ensureBuilt } from '@kalka/build-cache-tools'
import { resolveWorkspaceRoot } from '@kalka/package-artifacts-tools/workspace'

import { type BrandTarget, TARGET_NAMES, TARGETS } from './config.ts'
import { drawIcons, type Icons } from './icons.ts'
import { iconProblems } from './problems.ts'

export type { BrandTarget } from './config.ts'

export const repositoryRoot = await resolveWorkspaceRoot(fileURLToPath(import.meta.url))

const TOOLS = ['brand', 'build-cache'].flatMap((tool) => [
  `tools/generate/${tool}/package.json`,
  `tools/generate/${tool}/src`
])
const ARTWORK = ['assets/brand/mark.svg', 'assets/brand/mark-micro.svg']
const INPUTS = [...ARTWORK, ...TOOLS, 'bun.lock', 'package.json']

async function assertSound(icons: Icons, target: BrandTarget): Promise<void> {
  const problems = await iconProblems(icons, target)
  if (problems.length > 0) throw new Error(`Icons of ${target}:\n${problems.join('\n')}`)
}

/**
 * Draws the icons of sites whose artwork or tools changed. The configurations of Vite, VitePress
 * and Storybook call it, so nobody has to; the shipped app never does.
 */
export async function ensureBrandAssets(
  targets: readonly BrandTarget[] = TARGET_NAMES,
  { root = repositoryRoot, force }: { root?: string; force?: boolean } = {}
): Promise<void> {
  const { arch, platform, versions } = process
  const salt = JSON.stringify([platform, arch, versions, sharp.versions])
  // The same icons go to every site.
  let drawn: Promise<Icons> | undefined
  const builds = targets.map((target): Build => ({
    name: target,
    inputs: INPUTS,
    salt,
    async make() {
      drawn ??= drawIcons(root)
      const icons = await drawn
      await assertSound(icons, target)
      const { folder, icons: names } = TARGETS[target]
      return new Map(
        Object.keys(names).map((file) => [`${folder}/${file}`, icons.get(file) ?? new Uint8Array()])
      )
    }
  }))
  for (const target of await ensureBuilt(root, 'brand', builds, { force }))
    console.info(`Generated ${target} brand assets`)
}

/** Draws icons twice without writing them: they must be sound, and the same both times. */
export async function checkBrandAssets(targets: readonly BrandTarget[], root = repositoryRoot) {
  const [first, second] = [await drawIcons(root), await drawIcons(root)]
  for (const target of targets) {
    await assertSound(first, target)
    for (const file of Object.keys(TARGETS[target].icons)) {
      const again = second.get(file)
      if (!again || !first.get(file)?.equals(again))
        throw new Error(`${file} is not the same when it is drawn twice`)
    }
    console.info(`Verified ${target} brand assets`)
  }
}
