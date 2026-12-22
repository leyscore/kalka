import * as v from 'valibot'

import { parseAs } from './json.ts'

const insideArchive = v.pipe(
  v.string(),
  v.nonEmpty(),
  v.check((file) => !/^\/|\\|(?:^|\/)\.\.?(?:\/|$)/.test(file), 'Expected a path in the package')
)

/** `npm pack --json` answers with a list, which holds one archive for one package. */
const packAnswer = v.strictTuple([
  v.object({
    filename: v.pipe(v.string(), v.regex(/^[^/\\]+\.tgz$/)),
    files: v.array(v.object({ path: insideArchive }))
  })
])

/** The archive that `npm pack --json` says it wrote, and the files in it. */
export function packedArchive(answer: string): { filename: string; files: string[] } {
  const [{ filename, files }] = parseAs(packAnswer, answer, {
    from: 'npm pack',
    expected: 'invalid response'
  })
  return { filename, files: files.map((file) => file.path) }
}

const notFound = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({ error: v.object({ code: v.literal('E404') }) })
)

/** Whether `npm view --json` answered that there is no such version, and not another error. */
export function isMissingFromRegistry(answer: string): boolean {
  return v.is(notFound, answer)
}

/** Checks that `npm view <package> version --json` answered with the version it was asked for. */
export function requirePublishedVersion(answer: string, version: string): void {
  parseAs(v.literal(version), answer, {
    from: 'npm view',
    expected: `expected version ${version}`
  })
}
