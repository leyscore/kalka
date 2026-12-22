import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

import { unpack } from '@publint/pack'

import { entrypointsOf } from './manifest/entrypoints.ts'
import { assertSound, type PackageProblem } from './manifest/problems.ts'
import { parseManifest, type PackageManifest } from './manifest/schema.ts'

export interface Tarball {
  file: string
  manifest: PackageManifest
  /** The packed files, relative to the package. */
  contents: Set<string>
}

/** npm puts every file of a package under this folder of its archive. */
const PACKAGE = 'package/'
const MANIFEST = `${PACKAGE}package.json`

/** Reads the archive in this process, so that no `tar` program is needed. */
export async function readTarball(file: string): Promise<Tarball> {
  const { files } = await unpack(await readFile(file))
  const manifest = files.find(({ name }) => name === MANIFEST)
  if (!manifest) throw new Error(`${file}: ${MANIFEST} is missing`)
  return {
    file,
    manifest: parseManifest(new TextDecoder().decode(manifest.data), `${file}: ${MANIFEST}`),
    contents: new Set(
      files.flatMap(({ name }) => (name.startsWith(PACKAGE) ? name.slice(PACKAGE.length) : []))
    )
  }
}

function isPacked(target: string, contents: Set<string>): boolean {
  const wanted = target.replace(/^\.\//, '')
  if (!wanted.includes('*')) return contents.has(wanted)
  const pattern = new RegExp(`^${wanted.split('*').map(RegExp.escape).join('.*')}$`)
  return [...contents].some((file) => pattern.test(file))
}

/** The files that the packed manifest promises but the archive does not hold. */
export function tarballProblems({ contents, manifest }: Tarball): PackageProblem[] {
  return entrypointsOf(manifest)
    .filter(({ file }) => !isPacked(file, contents))
    .map(({ field, file }) => ({
      packageName: manifest.name,
      field,
      message: `target is missing (${file})`
    }))
}

/** Reads archives and refuses all of them when one breaks a promise of its manifest. */
export async function readSoundTarballs(files: readonly string[]): Promise<Tarball[]> {
  const tarballs = await Promise.all(files.map(readTarball))
  assertSound(tarballs.flatMap(tarballProblems))
  return tarballs
}

export async function tarballsIn(directory: string): Promise<string[]> {
  const names = await readdir(directory)
  return names
    .filter((name) => name.endsWith('.tgz'))
    .sort()
    .map((name) => path.join(directory, name))
}
