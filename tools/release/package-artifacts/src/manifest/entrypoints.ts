import type { PackageProblem } from './problems.ts'
import type { PackageManifest, Target } from './schema.ts'

export interface Entrypoint {
  /** The path of the entry in the manifest, such as `exports["."].bun`. */
  field: string
  file: string
  /** The export condition that selects the file; `types` for declarations. */
  condition?: string
}

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/

function* filesOf(target: Target, field: string, condition?: string): Generator<Entrypoint> {
  if (typeof target === 'string') yield { field, file: target, condition }
  else if (Array.isArray(target)) {
    for (const [index, fallback] of target.entries())
      yield* filesOf(fallback, `${field}[${index}]`, condition)
  } else if (target) {
    for (const [key, inner] of Object.entries(target)) {
      const member = IDENTIFIER.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`
      yield* filesOf(inner, field + member, key.startsWith('.') ? condition : key)
    }
  }
}

/** Every file that the manifest promises to its consumers, in the order it is declared. */
export function entrypointsOf(manifest: PackageManifest): Entrypoint[] {
  const { bin, exports, main, types } = manifest
  const found: Entrypoint[] = []
  if (main) found.push({ field: 'main', file: main })
  if (types) found.push({ field: 'types', file: types, condition: 'types' })
  if (bin) found.push(...filesOf(bin, 'bin'))
  if (exports) found.push(...filesOf(exports, 'exports'))
  return found
}

/** What a consumer can write after `import`, leaving out patterns and the manifest itself. */
export function importSpecifiers({ exports, name }: PackageManifest): string[] {
  if (!exports || Array.isArray(exports)) return []
  const subpaths = typeof exports === 'string' ? [] : Object.keys(exports)
  // Without subpaths, the keys are the conditions of the package itself.
  if (!subpaths.some((key) => key.startsWith('.'))) return [name]
  return subpaths
    .filter((key) => key === '.' || (key.startsWith('./') && !key.includes('*')))
    .filter((key) => key !== './package.json')
    .map((key) => name + key.slice(1))
}

const DECLARATION = /\.d\.[cm]?ts$/
const TYPESCRIPT = /\.[cm]?tsx?$/

function* problemsWith({ condition, file }: Entrypoint, files: string[]): Generator<string> {
  const fromSource = file.startsWith('./src/')
  if (condition === 'types') {
    if (!DECLARATION.test(file)) yield `type target is not a declaration file (${file})`
    if (fromSource) yield `type target points to source (${file})`
  } else {
    if (DECLARATION.test(file)) yield `runtime target is a declaration file (${file})`
    // Only Bun runs TypeScript as it is.
    else if (TYPESCRIPT.test(file) && condition !== 'bun')
      yield `runtime target is TypeScript (${file})`
    if (fromSource && condition !== 'bun') yield `runtime target points to source (${file})`
  }
  const [folder = ''] = file.replace(/^\.\//, '').split('/')
  if (file !== './package.json' && !files.includes(folder))
    yield `target is excluded by files (${file})`
}

/** What would break for the consumers of a package published with this manifest. */
export function manifestProblems(manifest: PackageManifest): PackageProblem[] {
  const { files = [], name: packageName, publishConfig = {} } = manifest
  const problems: PackageProblem[] = []
  if (!files.includes('dist'))
    problems.push({ packageName, field: 'files', message: 'must include dist' })
  for (const entrypoint of entrypointsOf(manifest)) {
    for (const message of problemsWith(entrypoint, files))
      problems.push({ packageName, field: entrypoint.field, message })
  }
  if (['exports', 'main', 'types'].some((field) => field in publishConfig)) {
    problems.push({
      packageName,
      field: 'publishConfig',
      message: 'must not rewrite runtime entrypoints'
    })
  }
  return problems
}
